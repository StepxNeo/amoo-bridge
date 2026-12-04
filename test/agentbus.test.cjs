'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { AgentBus, FrameParser, MAX_FRAME } = require('../desktop/lib/agentbus.cjs');
function frame(value) { const b = Buffer.from(JSON.stringify(value)); const h = Buffer.alloc(4); h.writeUInt32BE(b.length); return Buffer.concat([h, b]); }
async function serverFor(t, handle, protocol = 3) {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    const reply = (req, payload, extra = {}) => socket.write(frame({ type: 'res', id: req.id, ok: true, payload, ...extra }));
    const parser = new FrameParser(req => {
      if (req.method === 'connect') { assert.equal(req.params.minProtocol, 3); assert.equal(req.params.maxProtocol, 3); reply(req, { protocol }); }
      else handle(req, reply, socket);
    });
    socket.on('data', b => parser.push(b));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { for (const s of sockets) s.destroy(); await new Promise(resolve => server.close(resolve)); });
  return server.address().port;
}
test('incremental framing handles every byte, coalescing and Unicode', () => {
  const values = []; const parser = new FrameParser(value => values.push(value));
  const input = Buffer.concat([frame({ text: '中文🙂' }), frame({ n: 2 })]);
  for (const byte of input) parser.push(Buffer.from([byte]));
  assert.deepEqual(values, [{ text: '中文🙂' }, { n: 2 }]);
  parser.push(Buffer.concat([frame({ n: 3 }), frame({ n: 4 })]));
  assert.equal(values.length, 4);
});
test('reject oversized/empty/invalid JSON and malformed UTF-8 frames', () => {
  for (const size of [0, MAX_FRAME + 1]) { const h = Buffer.alloc(4); h.writeUInt32BE(size); assert.throws(() => new FrameParser(() => {}).push(h), /length/); }
  assert.throws(() => new FrameParser(() => {}).push(Buffer.from([0, 0, 0, 1, 0xff])), /UTF-8/);
  assert.throws(() => new FrameParser(() => {}).push(frame([])), /envelope/);
});
test('TCP RPC correlates concurrent IDs, ignores unrelated frames, propagates errors', async t => {
  const port = await serverFor(t, (req, reply, socket) => {
    socket.write(frame({ type: 'event', event: 'status' }));
    socket.write(frame({ type: 'res', id: 'other', ok: true, payload: 'wrong' }));
    if (req.method === 'bad') reply(req, undefined, { ok: false, error: { message: 'denied', code: 'FORBIDDEN' } });
    else setTimeout(() => reply(req, req.params), req.params.delay);
  });
  const bus = await AgentBus.connect(port); t.after(() => bus.close());
  assert.deepEqual(await Promise.all([bus.call('echo', { delay: 15 }), bus.call('echo', { delay: 1 })]), [{ delay: 15 }, { delay: 1 }]);
  await assert.rejects(bus.call('bad'), error => error.code === 'ERPC' && error.rpcError.code === 'FORBIDDEN');
});
test('protocol mismatch and mid-frame disconnect reject cleanly', async t => {
  const wrong = await serverFor(t, () => {}, 2);
  await assert.rejects(AgentBus.connect(wrong), /protocol 3/);
  const port = await serverFor(t, (req, reply, socket) => { socket.write(Buffer.from([0, 0, 0, 20, 123])); socket.end(); });
  const bus = await AgentBus.connect(port); t.after(() => bus.close());
  await assert.rejects(bus.call('truncated'), /closed/);
});
test('send polls exact run, not stale, TOOL_CALLS, streaming or child_running', async t => {
  let sends = 0; let polls = 0;
  const port = await serverFor(t, (req, reply) => {
    if (req.method === 'chat.send') {
      sends++; assert.equal(req.params.idempotencyKey, 'key');
      assert.deepEqual(req.params.stepclaw, { session_id: 'session', msg_id: 'key', channelMessageId: 'key', trace_id: 'tr-key' });
      reply(req, { runId: 'run', accepted: true });
    }
    else {
      polls++;
      const rows = [
        [{ role: 'assistant', runId: 'old', stopReason: 'STOP' }],
        [{ role: 'assistant', runId: 'run', stopReason: 'TOOL_CALLS' }],
        [{ role: 'assistant', runId: 'run', stopReason: 'STOP', streaming: true }],
        [{ role: 'assistant', runId: 'run', stopReason: 'STOP', text: 'not final' }, { role: 'assistant', runId: 'run', stopReason: 'child_running' }],
        [{ role: 'assistant', runId: 'run', stopReason: 'child_running' }, { role: 'assistant', runId: 'run', stopReason: 'STOP', text: 'done' }]
      ];
      reply(req, { messages: rows[polls - 1] });
    }
  });
  const bus = await AgentBus.connect(port, { pollIntervalMs: 1 }); t.after(() => bus.close());
  const result = await bus.sendAndWait('session', 'hi', { idempotencyKey: 'key', timeoutMs: 1000 });
  assert.equal(result.message.text, 'done'); assert.equal(polls, 5); assert.equal(sends, 1);
});
test('remote failure terminals reject with confirmed run identity and detail', async t => {
  let sends = 0;
  const port = await serverFor(t, (req, reply) => {
    if (req.method === 'chat.send') {
      sends++;
      assert.equal(req.params.stepclaw.msg_id, req.params.idempotencyKey);
      assert.equal(req.params.stepclaw.channelMessageId, req.params.idempotencyKey);
      reply(req, { runId: 'failed-run' });
    } else reply(req, { messages: [{ role: 'assistant', runId: 'failed-run', stopReason: req.params.sessionId, errorMessage: 'backend unavailable' }] });
  });
  const bus = await AgentBus.connect(port); t.after(() => bus.close());
  for (const reason of ['ERROR', 'failed', 'cancelled', 'canceled', 'aborted']) {
    await assert.rejects(bus.sendAndWait(reason, 'hello', { idempotencyKey: `key-${reason}` }), error =>
      error.code === 'EREMOTE' && error.runId === 'failed-run' && error.idempotencyKey === `key-${reason}` &&
      error.stopReason === reason && error.resultUnknown === false && /backend unavailable/.test(error.message) && !/result unknown/.test(error.message));
  }
  assert.equal(sends, 5);
});
test('send timeout retains identity, does not resend, and permits late responses', async t => {
  let sends = 0;
  const port = await serverFor(t, (req, reply) => { if (req.method === 'chat.send') { sends++; reply(req, { runId: 'remote' }); } else reply(req, { messages: [{ role: 'assistant', runId: 'remote', stopReason: 'unknown_future_status' }] }); });
  const bus = await AgentBus.connect(port, { pollIntervalMs: 2 }); t.after(() => bus.close());
  await assert.rejects(bus.sendAndWait('s', 'hi', { timeoutMs: 25, idempotencyKey: 'stable' }), e => e.code === 'ETIMEDOUT' && e.runId === 'remote' && e.idempotencyKey === 'stable' && e.resultUnknown && /no automatic resend/.test(e.message));
  assert.equal(sends, 1); assert.equal(bus.pending.size, 0);
});
test('lost send acknowledgement is never retried; abort and close settle pending calls', async t => {
  let sends = 0;
  const port = await serverFor(t, req => { if (req.method === 'chat.send') sends++; });
  const bus = await AgentBus.connect(port, { timeoutMs: 30 }); t.after(() => bus.close());
  await assert.rejects(bus.sendAndWait('s', 'hi', { idempotencyKey: 'known' }), e => e.runId === 'known' && e.resultUnknown);
  assert.equal(sends, 1);
  const controller = new AbortController();
  const waiting = bus.sendAndWait('s', 'next', { signal: controller.signal }); controller.abort();
  await assert.rejects(waiting, e => e.code === 'ABORT_ERR' && !!e.idempotencyKey);
  const pending = bus.call('waiting'); const rejected = assert.rejects(pending, /closed/); await bus.close(); await rejected;
  assert.equal(bus.pending.size, 0);
});
test('server disconnect triggers cleanup exactly once', async t => {
  let cleanups = 0;
  const port = await serverFor(t, (req, reply, socket) => socket.destroy());
  const bus = await AgentBus.connect(port, { cleanup: () => { cleanups++; } });
  await assert.rejects(bus.call('bye')); await bus.close(); await bus.close();
  assert.equal(cleanups, 1);
});
