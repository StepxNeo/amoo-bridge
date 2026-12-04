'use strict';
const http = require('node:http');
const { randomUUID, timingSafeEqual } = require('node:crypto');
const { buildPrompt } = require('./prompt.cjs');
const BODY_LIMIT = 1024 * 1024;
function errorBody(message, type = 'invalid_request_error', extra = {}) { return { error: { message, type, ...extra } }; }
function authorized(header, key) {
  const a = Buffer.from(header ?? ''); const b = Buffer.from(`Bearer ${key}`);
  return a.length === b.length && timingSafeEqual(a, b);
}
async function readJSON(req) {
  const chunks = []; let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > BODY_LIMIT) { const err = new Error('请求体超过 1MB'); err.status = 413; throw err; }
    chunks.push(chunk);
  }
  try { const value = JSON.parse(Buffer.concat(chunks).toString('utf8')); if (!value || Array.isArray(value) || typeof value !== 'object') throw new Error(); return value; }
  catch { const err = new Error('请求体不是 JSON 对象'); err.status = 400; throw err; }
}
class Gateway {
  constructor({ config, send }) { this.config = config; this.send = send; this.server = null; this.port = null; this.busy = false; this.controllers = new Set(); this.lifecycle = Promise.resolve(); }
  start() {
    const operation = this.lifecycle.then(() => this._start());
    this.lifecycle = operation.catch(() => {});
    return operation;
  }
  stop() {
    const operation = this.lifecycle.then(() => this._stop());
    this.lifecycle = operation.catch(() => {});
    return operation;
  }
  async _start() {
    if (this.server) return this.port;
    const config = this.config();
    if (!config.apiKey) throw new Error('API Key 不能为空');
    for (let offset = 0; offset < 20; offset++) {
      const port = config.port === 0 ? 0 : config.port + offset;
      if (port > 65535) break;
      const server = http.createServer((req, res) => { this.route(req, res).catch(error => { if (!res.headersSent && !res.destroyed) this.json(res, error.status ?? 500, errorBody(error.message)); else res.end(); }); });
      server.requestTimeout = 30000; server.headersTimeout = 15000;
      try {
        await new Promise((resolve, reject) => { server.once('error', reject); server.listen(port, '127.0.0.1', resolve); });
        server.on('error', () => {});
        this.server = server; this.port = server.address().port; return this.port;
      } catch (error) { server.close(); if (error.code !== 'EADDRINUSE') throw error; }
    }
    throw new Error('没有可用端口');
  }
  async _stop() {
    for (const c of this.controllers) c.abort();
    const server = this.server; this.server = null; this.port = null;
    if (server) await new Promise(resolve => { server.close(resolve); server.closeAllConnections(); });
  }
  json(res, status, value) { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' }); res.end(JSON.stringify(value)); }
  async route(req, res) {
    const config = this.config();
    const origin = req.headers.origin;
    if (origin) {
      if (!(config.allowedOrigins ?? []).includes(origin)) return this.json(res, 403, errorBody('未允许的浏览器 Origin'));
      res.setHeader('Access-Control-Allow-Origin', origin); res.setHeader('Vary', 'Origin');
    }
    // Reject DNS rebinding to arbitrary host names even on loopback.
    if (!/^127\.0\.0\.1(?::\d+)?$/.test(req.headers.host ?? '')) return this.json(res, 403, errorBody('仅允许 127.0.0.1 Host'));
    if (req.method === 'OPTIONS') {
      res.writeHead(204, { 'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Allow-Headers': 'Authorization, Content-Type' }); return res.end();
    }
    const pathname = new URL(req.url, 'http://127.0.0.1').pathname;
    if (['/health', '/v1/health'].includes(pathname) && req.method === 'GET') return this.json(res, 200, { status: 'ok', mode: 'agentbus', version: require('../../package.json').version });
    if (!authorized(req.headers.authorization, config.apiKey)) return this.json(res, 401, errorBody('API Key 不正确', 'authentication_error'));
    if (pathname === '/v1/models' && req.method === 'GET') return this.json(res, 200, { object: 'list', data: [{ id: config.model, object: 'model', owned_by: 'local' }] });
    if (pathname !== '/v1/chat/completions' || req.method !== 'POST') return this.json(res, 404, errorBody('未知接口'));
    const body = await readJSON(req);
    if (body.model !== undefined && body.model !== config.model) return this.json(res, 404, errorBody('未知模型'));
    if (body.tools?.length || body.functions?.length || body.n > 1) return this.json(res, 400, errorBody('仅支持单条纯文本回复，不支持工具调用'));
    if (body.stream !== undefined && typeof body.stream !== 'boolean') return this.json(res, 400, errorBody('stream 必须为布尔值'));
    let prompt;
    try { prompt = await buildPrompt(body.messages, config); } catch (e) { return this.json(res, 400, errorBody(e.message)); }
    if (this.busy && !prompt.meta) return this.json(res, 409, errorBody('手机通道正在处理请求，请勿自动重试', 'busy_error'));
    const controller = new AbortController();
    const onClose = () => { if (!res.writableEnded) controller.abort(); };
    res.on('close', onClose);
    if (!prompt.meta) this.busy = true;
    this.controllers.add(controller);
    let heartbeat;
    try {
      if (body.stream) {
        res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
        res.flushHeaders();
        heartbeat = setInterval(() => { if (!res.destroyed) res.write(': waiting for Amoo\n\n'); }, 15000);
      }
      const result = prompt.meta ? { text: prompt.text } : await this.send(prompt.text, { signal: controller.signal, timeoutMs: config.timeoutMs });
      if (res.destroyed) return;
      const content = typeof result === 'string' ? result : result.text;
      if (typeof content !== 'string') throw new Error('AgentBus 未返回文本');
      const base = { id: `chatcmpl-${randomUUID()}`, created: Math.floor(Date.now() / 1000), model: config.model };
      if (body.stream) {
        for (const [delta, finish_reason] of [[{ role: 'assistant', content }, null], [{}, 'stop']]) res.write(`data: ${JSON.stringify({ ...base, object: 'chat.completion.chunk', choices: [{ index: 0, delta, finish_reason }] })}\n\n`);
        res.end('data: [DONE]\n\n');
      } else this.json(res, 200, { ...base, object: 'chat.completion', choices: [{ index: 0, message: { role: 'assistant', content }, finish_reason: 'stop' }] });
    } catch (error) {
      const detail = errorBody(error.message, 'amoo_error', { runId: error.runId, idempotencyKey: error.idempotencyKey });
      if (!res.destroyed) {
        if (body.stream) { res.write(`data: ${JSON.stringify(detail)}\n\n`); res.end('data: [DONE]\n\n'); }
        else this.json(res, 502, detail);
      }
    } finally {
      clearInterval(heartbeat); res.off('close', onClose); this.controllers.delete(controller);
      if (!prompt.meta) this.busy = false;
    }
  }
}
module.exports = { Gateway, authorized };
