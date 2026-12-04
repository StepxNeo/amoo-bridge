'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const net = require('node:net');
const { AgentBus, FrameParser } = require('../desktop/lib/agentbus.cjs');
const { Gateway } = require('../desktop/lib/gateway.cjs');
const { replyText } = require('../desktop/lib/reply.cjs');
test('HTTP -> protocol3 handshake -> single send -> history -> OpenAI response', async t => {
  let sends = 0;
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket));
    const parser = new FrameParser(frame => {
      let payload;
      if (frame.method === 'connect') { assert.equal(frame.params.minProtocol, 3); payload = { protocol: 3 }; }
      else if (frame.method === 'chat.send') { sends++; assert.equal(frame.params.text, '真实用户问题'); assert.equal(frame.params.stepclaw.session_id, 'test-session'); payload = { accepted: true, runId: 'integration-run' }; }
      else if (frame.method === 'chat.history') payload = { messages: [{ role: 'assistant', text: '手机结构化回复', runId: 'integration-run', stopReason: 'STOP' }] };
      else throw new Error('unexpected method');
      const data = Buffer.from(JSON.stringify({ type: 'res', id: frame.id, ok: true, payload }));
      const head = Buffer.alloc(4); head.writeUInt32BE(data.length); socket.write(Buffer.concat([head, data]));
    }); socket.on('data', chunk => parser.push(chunk));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { for (const socket of sockets) socket.destroy(); return new Promise(resolve => server.close(resolve)); });
  const config = { port: 0, apiKey: 'integration-secret', model: 'amoo-phone', timeoutMs: 1000 };
  const gateway = new Gateway({ config: () => config, send: async (text, options) => {
    const bus = await AgentBus.connect(server.address().port);
    try { return replyText(await bus.sendAndWait('test-session', text, options)); } finally { await bus.close(); }
  } });
  await gateway.start(); t.after(() => gateway.stop());
  const res = await fetch(`http://127.0.0.1:${gateway.port}/v1/chat/completions`, { method: 'POST', headers: { Authorization: 'Bearer integration-secret', 'Content-Type': 'application/json' }, body: JSON.stringify({ messages: [{ role: 'system', content: 'not sent' }, { role: 'user', content: '<user_query>真实用户问题</user_query>' }] }) });
  assert.equal(res.status, 200); assert.equal((await res.json()).choices[0].message.content, '手机结构化回复'); assert.equal(sends, 1);
});
test('reply conversion handles multipart text and rejects silent empty results', () => {
  assert.deepEqual(replyText({ message: { content: [{ type: 'text', text: 'a' }, { type: 'text', text: 'b' }] } }), { text: 'a\nb' });
  assert.throws(() => replyText({ runId: 'r', message: {} }), e => e.runId === 'r');
});
