'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { Gateway } = require('../desktop/lib/gateway.cjs');
async function setup(t, send = async () => ({ text: '你好，世界' })) {
  const config = { port: 0, apiKey: 'test-secret-key', model: 'amoo-phone', timeoutMs: 3000, allowedOrigins: [] };
  const gateway = new Gateway({ config: () => config, send });
  await gateway.start(); t.after(() => gateway.stop());
  const base = `http://127.0.0.1:${gateway.port}`;
  const post = (body, headers = {}) => fetch(base + '/v1/chat/completions', { method: 'POST', headers: { Authorization: 'Bearer test-secret-key', 'Content-Type': 'application/json', ...headers }, body: typeof body === 'string' ? body : JSON.stringify(body) });
  return { gateway, config, base, post };
}
test('concurrent start and stop calls serialize without leaking listeners', async t => {
  const { gateway } = await setup(t);
  await gateway.stop();
  const [a, b] = await Promise.all([gateway.start(), gateway.start()]);
  assert.equal(a, b);
  await gateway.stop();
  await Promise.all([gateway.start(), gateway.stop()]);
  assert.equal(gateway.server, null);
  await assert.rejects(fetch(`http://127.0.0.1:${a}/health`));
});
const message = { model: 'amoo-phone', messages: [{ role: 'user', content: '你好' }] };
test('health, bearer authentication, models and unknown route', async t => {
  const { base } = await setup(t);
  assert.equal((await fetch(base + '/health')).status, 200);
  const bad = await fetch(base + '/v1/models'); assert.equal(bad.status, 401); assert.ok(!(await bad.text()).includes('test-secret-key'));
  const headers = { Authorization: 'Bearer test-secret-key' };
  assert.equal((await (await fetch(base + '/v1/models', { headers })).json()).data[0].id, 'amoo-phone');
  assert.equal((await fetch(base + '/unknown', { headers })).status, 404);
});
test('completion and synthesized SSE match OpenAI shape', async t => {
  const { post } = await setup(t);
  const reply = await (await post(message)).json(); assert.equal(reply.choices[0].message.content, '你好，世界');
  const res = await post({ ...message, stream: true }); assert.match(res.headers.get('content-type'), /text\/event-stream/);
  const events = (await res.text()).split('\n\n').filter(Boolean); assert.equal(events.at(-1), 'data: [DONE]');
  assert.equal(JSON.parse(events[0].slice(6)).choices[0].delta.role, 'assistant');
  assert.equal(JSON.parse(events[1].slice(6)).choices[0].finish_reason, 'stop');
});
test('reject malformed requests, tools, unknown model and oversized body', async t => {
  const { post } = await setup(t);
  for (const body of ['{', 'null', { messages: [] }, { ...message, tools: [{}] }, { ...message, stream: 'true' }]) assert.equal((await post(body)).status, 400);
  assert.equal((await post({ ...message, model: 'other' })).status, 404);
  assert.equal((await post('x'.repeat(1024 * 1024 + 1))).status, 413);
});
test('origin allowlist and preflight', async t => {
  const { config, post, base } = await setup(t);
  assert.equal((await post(message, { Origin: 'https://evil.example' })).status, 403);
  config.allowedOrigins = ['http://127.0.0.1:3000'];
  const res = await fetch(base, { method: 'OPTIONS', headers: { Origin: config.allowedOrigins[0] } });
  assert.equal(res.status, 204); assert.equal(res.headers.get('access-control-allow-origin'), config.allowedOrigins[0]);
});
test('busy requests cannot enqueue duplicate phone sends', async t => {
  let release; let entered; const started = new Promise(r => { entered = r; }); let count = 0;
  const { post } = await setup(t, async () => { count++; entered(); await new Promise(r => { release = r; }); return 'ok'; });
  const first = post(message); await started;
  try { assert.equal((await post(message)).status, 409); assert.equal(count, 1); } finally { release(); }
  assert.equal((await first).status, 200);
});
test('uncertain failure exposes run reference without resending', async t => {
  let calls = 0;
  const { post } = await setup(t, async () => { calls++; const error = new Error('发送结果未知，请先确认'); error.runId = 'run-1'; throw error; });
  const res = await post(message); assert.equal(res.status, 502); assert.equal((await res.json()).error.runId, 'run-1'); assert.equal(calls, 1);
});
