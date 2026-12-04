'use strict';
// Independent wire-protocol implementation using only Node built-ins.
const net = require('node:net');
const { randomUUID } = require('node:crypto');
const { EventEmitter } = require('node:events');
const { TextDecoder } = require('node:util');
const MAX_FRAME = 8 * 1024 * 1024;
const TERMINAL = new Set(['stop', 'end_turn', 'completed', 'complete', 'finished', 'error', 'failed', 'cancelled', 'canceled', 'aborted', 'length', 'max_tokens']);
const FAILED_TERMINAL = new Set(['error', 'failed', 'cancelled', 'canceled', 'aborted']);
function fault(message, code) { return Object.assign(new Error(message), { code }); }
function duration(value, fallback) {
  const n = value === undefined ? fallback : value;
  if (!Number.isInteger(n) || n < 1 || n > 2147483647) throw new TypeError('timeout/interval must be a positive bounded integer');
  return n;
}
class FrameParser {
  constructor(onFrame) { this.onFrame = onFrame; this.header = Buffer.alloc(4); this.headerUsed = 0; this.body = null; this.used = 0; }
  push(chunk) {
    let offset = 0;
    while (offset < chunk.length) {
      if (!this.body) {
        const n = Math.min(4 - this.headerUsed, chunk.length - offset);
        chunk.copy(this.header, this.headerUsed, offset, offset + n); this.headerUsed += n; offset += n;
        if (this.headerUsed !== 4) continue;
        const size = this.header.readUInt32BE(0); this.headerUsed = 0;
        if (size < 1 || size > MAX_FRAME) throw fault('Invalid AgentBus frame length', 'EPROTOCOL');
        this.body = Buffer.allocUnsafe(size); this.used = 0;
      }
      const n = Math.min(this.body.length - this.used, chunk.length - offset);
      chunk.copy(this.body, this.used, offset, offset + n); this.used += n; offset += n;
      if (this.used === this.body.length) {
        const body = this.body; this.body = null; this.used = 0;
        let value;
        try { value = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body)); }
        catch { throw fault('Invalid AgentBus UTF-8/JSON frame', 'EPROTOCOL'); }
        if (!value || typeof value !== 'object' || Array.isArray(value)) throw fault('Invalid AgentBus envelope', 'EPROTOCOL');
        this.onFrame(value);
      }
    }
  }
}
class AgentBus extends EventEmitter {
  constructor(socket, options = {}) {
    super(); this.socket = socket; this.pending = new Map(); this.closed = false;
    this.timeoutMs = duration(options.timeoutMs, 15000); this.pollIntervalMs = duration(options.pollIntervalMs, 250);
    this.cleanup = options.cleanup; this.closePromise = null;
    const parser = new FrameParser(value => this._receive(value));
    socket.on('data', chunk => { try { parser.push(chunk); } catch (e) { this._fail(e); } });
    socket.on('error', error => this._fail(error));
    socket.on('close', () => this._fail(fault('AgentBus connection closed', 'ECONNCLOSED')));
    socket.setNoDelay(true);
  }
  static async connect(port, options = {}) {
    if (!Number.isInteger(port) || port < 1 || port > 65535) throw new TypeError('Invalid TCP port');
    const timeoutMs = duration(options.timeoutMs, 15000);
    const socket = net.createConnection({ host: '127.0.0.1', port });
    const bus = new AgentBus(socket, options);
    try {
      await new Promise((resolve, reject) => {
        const timer = setTimeout(() => done(fault('AgentBus TCP connect timed out', 'ETIMEDOUT')), timeoutMs);
        const done = error => { clearTimeout(timer); socket.off('connect', ready); socket.off('error', failed); socket.off('close', closed); error ? reject(error) : resolve(); };
        const ready = () => done(); const failed = error => done(error); const closed = () => done(fault('AgentBus closed before connect', 'ECONNCLOSED'));
        socket.once('connect', ready); socket.once('error', failed); socket.once('close', closed);
      });
      const hello = await bus.call('connect', { minProtocol: 3, maxProtocol: 3, role: 'channel', client: { id: `amoo-desktop-${randomUUID()}`, displayName: 'Amoo Desktop', version: require('../../package.json').version, platform: process.platform } });
      if (!hello || hello.protocol !== 3) throw fault('AgentBus requires protocol 3', 'EPROTOCOL');
      bus.hello = hello; return bus;
    } catch (error) { await bus.close().catch(() => {}); throw error; }
  }
  _receive(value) {
    if (value.type !== 'res') { this.emit('message', value); return; }
    const pending = this.pending.get(value.id);
    if (!pending) return; // Late or unrelated responses cannot satisfy another RPC.
    if (value.ok === true) pending.finish(null, value.payload);
    else if (value.ok === false) {
      const error = fault(typeof value.error === 'string' ? value.error : value.error?.message || 'AgentBus RPC rejected', 'ERPC');
      error.rpcError = value.error; pending.finish(error);
    } else pending.finish(fault('AgentBus response missing boolean ok', 'EPROTOCOL'));
  }
  _fail(error) {
    if (!this.closed) { this.closed = true; this.socket.destroy(); }
    for (const pending of this.pending.values()) pending.finish(error);
    this._cleanup().catch(error => { this.cleanupError = error; });
  }
  _cleanup() {
    if (!this.closePromise) this.closePromise = Promise.resolve().then(() => this.cleanup?.());
    return this.closePromise;
  }
  call(method, params = {}, options = {}) {
    if (typeof method !== 'string' || !method) return Promise.reject(new TypeError('method required'));
    if (this.closed || this.socket.destroyed) return Promise.reject(fault('AgentBus is closed', 'ECONNCLOSED'));
    const timeoutMs = duration(options.timeoutMs, this.timeoutMs);
    const id = randomUUID();
    let body;
    try { body = Buffer.from(JSON.stringify({ type: 'req', id, method, params }), 'utf8'); }
    catch (error) { return Promise.reject(error); }
    if (body.length > MAX_FRAME) return Promise.reject(fault('AgentBus request exceeds 8 MiB', 'EMSGSIZE'));
    if (options.signal?.aborted) return Promise.reject(fault('Operation aborted', 'ABORT_ERR'));
    const frame = Buffer.allocUnsafe(body.length + 4); frame.writeUInt32BE(body.length); body.copy(frame, 4);
    return new Promise((resolve, reject) => {
      const abort = () => finish(fault('Operation aborted; remote result may be unknown', 'ABORT_ERR'));
      const timer = setTimeout(() => finish(fault(`RPC ${method} timed out; result unknown, do not blindly retry`, 'ETIMEDOUT')), timeoutMs);
      const finish = (error, payload) => {
        clearTimeout(timer); options.signal?.removeEventListener('abort', abort); this.pending.delete(id);
        if (error) { error.requestId = id; error.method = method; reject(error); } else resolve(payload);
      };
      this.pending.set(id, { finish }); options.signal?.addEventListener('abort', abort, { once: true });
      this.socket.write(frame, error => { if (error) finish(error); });
    });
  }
  async sendAndWait(sessionId, text, options = {}) {
    if (typeof sessionId !== 'string' || !sessionId.trim() || typeof text !== 'string' || !text.trim()) throw new TypeError('sessionId and text required');
    const timeoutMs = duration(options.timeoutMs, 120000);
    const idempotencyKey = options.idempotencyKey ?? randomUUID();
    if (typeof idempotencyKey !== 'string' || !idempotencyKey.trim()) throw new TypeError('idempotencyKey required');
    let runId = idempotencyKey;
    const deadline = Date.now() + timeoutMs;
    const remaining = () => { const left = deadline - Date.now(); if (left <= 0) throw fault('Message completion timed out', 'ETIMEDOUT'); return Math.min(left, this.timeoutMs); };
    try {
      // Minimal channel correlation metadata; do not fabricate device/user context.
      // Keep message identity stable with the caller's deduplication key.
      const stepclaw = { session_id: sessionId, msg_id: idempotencyKey, channelMessageId: idempotencyKey, trace_id: `tr-${idempotencyKey}` };
      const receipt = await this.call('chat.send', { sessionId, text, idempotencyKey, stepclaw }, { timeoutMs: remaining(), signal: options.signal });
      if (typeof receipt?.runId === 'string' && receipt.runId) runId = receipt.runId;
      if (receipt?.accepted === false) throw fault('Message rejected', 'EREJECTED');
      if (!receipt || !(receipt.runId || receipt.accepted === true || ['started', 'accepted', 'queued'].includes(receipt.status))) throw fault('Unrecognized send receipt', 'EPROTOCOL');
      while (true) {
        const history = await this.call('chat.history', { sessionId, limit: 100 }, { timeoutMs: remaining(), signal: options.signal });
        if (!Array.isArray(history?.messages)) throw fault('Invalid chat.history messages', 'EPROTOCOL');
        const matching = history.messages.filter(m => m && m.role === 'assistant' && m.runId === runId);
        // chat.history is chronological: only the newest matching state is authoritative.
        // Earlier child_running/tool-call messages must not mask a later final reply.
        const last = matching.at(-1);
        const stopReason = String(last?.stopReason).toLowerCase();
        if (last && last.streaming !== true && TERMINAL.has(stopReason)) {
          if (FAILED_TERMINAL.has(stopReason)) {
            const detail = typeof last.errorMessage === 'string' ? last.errorMessage : typeof last.error === 'string' ? last.error : last.error?.message;
            const error = fault(`Remote run ${runId} ended with ${stopReason}${detail ? `: ${detail}` : ''}`, 'EREMOTE');
            error.stopReason = last.stopReason; error.remoteMessage = last; error.resultUnknown = false;
            throw error;
          }
          return { runId, idempotencyKey, message: last, history };
        }
        await new Promise((resolve, reject) => {
          const abort = () => { clearTimeout(timer); reject(fault('Operation aborted', 'ABORT_ERR')); };
          const timer = setTimeout(() => { options.signal?.removeEventListener('abort', abort); resolve(); }, Math.min(this.pollIntervalMs, remaining()));
          if (options.signal?.aborted) abort(); else options.signal?.addEventListener('abort', abort, { once: true });
        });
      }
    } catch (error) {
      error.runId = runId; error.idempotencyKey = idempotencyKey;
      if (error.code === 'EREJECTED' || error.code === 'EREMOTE') error.resultUnknown = false;
      else { error.resultUnknown = true; error.message += `; result unknown (runId=${runId}, idempotencyKey=${idempotencyKey}); inspect history before retrying; no automatic resend performed`; }
      throw error;
    }
  }
  async close() {
    this._fail(fault('AgentBus closed by client', 'ECONNCLOSED'));
    await this._cleanup();
  }
}
module.exports = { AgentBus, FrameParser, MAX_FRAME };
