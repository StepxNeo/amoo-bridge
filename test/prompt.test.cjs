'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const { buildPrompt, detectPaths, expandPath, LIMITS } = require('../desktop/lib/prompt.cjs');
test('extract latest query and strip reminders, ignoring older attachments', async () => {
  const result = await buildPrompt([{ role: 'system', content: 'never send' }, { role: 'user', content: [{ type: 'file', file: { filename: 'old', file_data: Buffer.from('old-secret').toString('base64') } }] }, { role: 'user', content: 'wrapper <user_query>问题<system-reminder x="1">private</system-reminder></user_query>' }]);
  assert.equal(result.text, '问题');
});
test('multipart input, bounded question, image notice, title handling', async () => {
  const result = await buildPrompt([{ role: 'user', content: [{ type: 'text', text: '一' }, { type: 'text', text: '二' }, { type: 'image_url', image_url: { url: 'x' } }] }]);
  assert.match(result.text, /一\n二/); assert.match(result.text, /不支持图片/);
  assert.equal((await buildPrompt([{ role: 'user', content: 'x'.repeat(2000) }])).text.length, LIMITS.question);
  assert.equal((await buildPrompt([{ role: 'user', content: 'Generate a concise, sentence-case title for chat' }])).meta, true);
});
test('Windows paths, environment expansion and quoted spaces', () => {
  assert.deepEqual(detectPaths('read "C:\\Users\\Alice\\My Documents\\a.txt"'), ['C:\\Users\\Alice\\My Documents\\a.txt']);
  assert.ok(detectPaths('read %USERPROFILE%\\note.txt').includes('%USERPROFILE%\\note.txt'));
  assert.ok(detectPaths('read \\?\\C:\\note.txt').length === 0); // malformed single-backslash prefix is not absolute
  assert.equal(expandPath('%userprofile%\\a', { USERPROFILE: 'C:\\Users\\Alice' }), 'C:\\Users\\Alice\\a');
  assert.equal(expandPath('~/a', {}, '/home/user'), '/home/user/a');
});
test('local reads opt-in, allowlisted, bounded, rejecting symlink escapes', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amoo-prompt-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const allowed = path.join(root, 'allowed'); await fs.mkdir(allowed);
  const file = path.join(allowed, 'data.txt'); await fs.writeFile(file, 'local-secret');
  const outside = path.join(root, 'outside.txt'); await fs.writeFile(outside, 'outside-secret');
  const messages = [{ role: 'user', content: `读取 "${file}" "${outside}"` }];
  assert.ok(!(await buildPrompt(messages)).text.includes('local-secret'));
  const options = { fileInjection: true, fileRoots: [allowed] };
  const result = await buildPrompt(messages, options); assert.match(result.text, /local-secret/); assert.ok(!result.text.includes('outside-secret'));
  if (process.platform !== 'win32') { const link = path.join(allowed, 'link.txt'); await fs.symlink(outside, link); assert.ok(!(await buildPrompt([{ role: 'user', content: `读取 "${link}"` }], options)).text.includes('outside-secret')); }
  await fs.writeFile(file, 'x'.repeat(100000));
  assert.ok((await buildPrompt(messages, options)).text.length <= LIMITS.total);
});
test('old title prompts cannot suppress a new user request', async () => {
  const result = await buildPrompt([{ role: 'user', content: 'Generate a concise, sentence-case title for previous chat' }, { role: 'user', content: '真正的问题' }]);
  assert.equal(result.meta, false); assert.equal(result.text, '真正的问题');
});
test('UNC paths never reach filesystem probes', async t => {
  const original = fs.realpath; const calls = [];
  fs.realpath = async candidate => { calls.push(candidate); throw new Error('unexpected probe'); };
  t.after(() => { fs.realpath = original; });
  await buildPrompt([{ role: 'user', content: String.raw`读取 \\attacker\share\secret.txt` }], { fileInjection: true, fileRoots: ['C:\\Safe'] });
  assert.deepEqual(calls, []);
});
test('attachment text is supported but binary and oversized attachment not sent', async () => {
  const message = data => [{ role: 'user', content: [{ type: 'text', text: 'read it' }, { type: 'file', file: { filename: 'a', file_data: data } }] }];
  assert.match((await buildPrompt(message('data:text/plain;base64,aGVsbG8='))).text, /hello/);
  assert.match((await buildPrompt(message('AAEC'))).text, /二进制/);
  assert.match((await buildPrompt(message('YQ=='.repeat(20000)))).text, /超过 16KB/);
});
