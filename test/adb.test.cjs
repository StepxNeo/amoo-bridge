'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const os = require('node:os');
const path = require('node:path');
const net = require('node:net');
const { Adb, discoverAdb, parseDevices, validateAddress } = require('../desktop/lib/adb.cjs');
const { FrameParser } = require('../desktop/lib/agentbus.cjs');
function mockAdb(handler) {
  return new Adb({ adbPath: process.execPath, execFile(file, args, options, cb) { assert.equal(file, process.execPath); handler(args, options, cb); } });
}
test('discovery precedence configured, bundled, SDK then PATH; invalid explicit path fails closed', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amoo-adb-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bin = process.platform === 'win32' ? 'adb.exe' : 'adb';
  const resourcesPath = path.join(root, 'resources'); const sdk = path.join(root, 'sdk'); const tools = path.join(root, 'tools');
  for (const dir of [path.join(resourcesPath, 'platform-tools'), path.join(sdk, 'platform-tools'), tools]) { await fs.mkdir(dir, { recursive: true }); await fs.writeFile(path.join(dir, bin), 'mock executable'); await fs.chmod(path.join(dir, bin), 0o755); }
  const env = { ANDROID_SDK_ROOT: sdk, PATH: tools };
  assert.equal(await discoverAdb({ adbPath: process.execPath, resourcesPath, env }), process.execPath);
  assert.equal(await discoverAdb({ resourcesPath, env }), path.join(resourcesPath, 'platform-tools', bin));
  assert.equal(await discoverAdb({ env }), path.join(sdk, 'platform-tools', bin));
  assert.equal(await discoverAdb({ env: { PATH: tools } }), path.join(tools, bin));
  await assert.rejects(discoverAdb({ adbPath: path.join(root, 'missing'), env }), /Configured adb/);
  await assert.rejects(discoverAdb({ env: {} }), /not found/);
});
test('discovers resources tools/platform-tools before SDK', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amoo-tools-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const bin = process.platform === 'win32' ? 'adb.exe' : 'adb';
  for (const directory of ['tools/platform-tools', 'sdk/platform-tools']) {
    await fs.mkdir(path.join(root, directory), { recursive: true });
    await fs.writeFile(path.join(root, directory, bin), 'mock'); await fs.chmod(path.join(root, directory, bin), 0o755);
  }
  assert.equal(await discoverAdb({ resourcesPath: root, env: { ANDROID_HOME: path.join(root, 'sdk') } }), path.join(root, 'tools', 'platform-tools', bin));
});
test('Windows LOCALAPPDATA, Scoop and Chocolatey locations without PATH', async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'amoo-windows-')); t.after(() => fs.rm(root, { recursive: true, force: true }));
  const cases = [
    [{ LOCALAPPDATA: path.join(root, 'local') }, 'local/Android/Sdk/platform-tools/adb.exe'],
    [{ SCOOP: path.join(root, 'scoop-custom') }, 'scoop-custom/apps/adb/current/platform-tools/adb.exe'],
    [{ SCOOP: path.join(root, 'scoop-direct') }, 'scoop-direct/apps/adb/current/adb.exe'],
    [{ USERPROFILE: path.join(root, 'user') }, 'user/scoop/shims/adb.exe'],
    [{ SCOOP_GLOBAL: path.join(root, 'global') }, 'global/apps/adb/current/platform-tools/adb.exe'],
    [{ ChocolateyInstall: path.join(root, 'choco') }, 'choco/bin/adb.exe'],
    [{ ChocolateyInstall: path.join(root, 'choco-lib') }, 'choco-lib/lib/adb/tools/platform-tools/adb.exe'],
    [{ ProgramData: path.join(root, 'program-data') }, 'program-data/chocolatey/lib/adb/tools/adb.exe'],
    [{ ProgramData: path.join(root, 'program-scoop') }, 'program-scoop/scoop/apps/adb/current/platform-tools/adb.exe']
  ];
  for (const [env, relative] of cases) {
    const executable = path.join(root, relative); await fs.mkdir(path.dirname(executable), { recursive: true }); await fs.writeFile(executable, 'mock');
    assert.equal(await discoverAdb({ platform: 'win32', env }), executable);
  }
  const sdkEnv = { ...cases[0][0], ...cases[1][0], ...cases[5][0] };
  assert.equal(await discoverAdb({ platform: 'win32', env: sdkEnv }), path.join(root, cases[0][1]));
});
test('devices includes USB, IP wireless, mDNS, unauthorized and offline entries', async () => {
  const output = 'List of devices attached\nusb device product:p model:Phone_X device:x transport_id:1\n192.168.1.3:5555 device model:Wifi\nadb-id._adb-tls-connect._tcp device\nusb2 unauthorized\nusb3 offline\n';
  const adb = mockAdb((args, options, cb) => { assert.deepEqual(args, ['devices', '-l']); cb(null, output); });
  const devices = await adb.devices(); assert.equal(devices.length, 5); assert.equal(devices[0].model, 'Phone_X'); assert.equal(devices[0].wireless, false); assert.equal(devices[1].wireless, true); assert.equal(devices[2].wireless, true); assert.equal(devices[3].state, 'unauthorized');
  assert.deepEqual(parseDevices('List of devices attached\n\n'), []);
});
test('execFile uses no shell, windowsHide, UTF8, timeout and bounded buffers', async () => {
  const adb = mockAdb((args, options, cb) => { assert.equal(options.shell, false); assert.equal(options.windowsHide, true); assert.equal(options.encoding, 'utf8'); assert.equal(options.timeout, 15000); assert.equal(options.maxBuffer, 1048576); cb(null, '中文'); });
  assert.equal(await adb.run(['version']), '中文');
  const failed = mockAdb((args, options, cb) => cb(Object.assign(new Error('timed out'), { code: 'ETIMEDOUT' }), '', 'failure'));
  await assert.rejects(failed.devices(), e => e.code === 'ETIMEDOUT' && e.stderr === 'failure');
});
test('real execFile timeout and output bound apply', async () => {
  const adb = new Adb({ adbPath: process.execPath, timeoutMs: 100, maxBuffer: 1024 });
  await assert.rejects(adb.run(['-e', 'setTimeout(()=>{},10000)']), /ADB command failed/);
  await assert.rejects(adb.run(['-e', 'process.stdout.write("x".repeat(100000))'], { timeoutMs: 2000 }), /ADB command failed/);
});
test('pair/connect require explicit valid address and never use shell parsing', async () => {
  for (const address of ['127.0.0.1:5555', 'phone.local:12345', '[::1]:4567']) assert.equal(validateAddress(address), address);
  for (const address of ['host', '-x:1234', 'host:0', 'host:65536', 'host:1;id', 'a b:123', '::1:5555', '[bad]:123', '999.999.999.999:123']) assert.throws(() => validateAddress(address));
  const calls = []; const adb = mockAdb((args, options, cb) => { calls.push(args); cb(null, args[0] === 'pair' ? 'Successfully paired to host:123' : 'connected to host:123'); });
  await adb.pair('host:123', '123456'); await adb.connect('host:123');
  assert.deepEqual(calls, [['pair', 'host:123', '123456'], ['connect', 'host:123']]);
  await assert.rejects(adb.pair('host:123', '123')); await assert.rejects(adb.connect('host')); assert.equal(calls.length, 2);
  const failed = mockAdb((args, options, cb) => cb(null, 'failed to connect to host:123'));
  await assert.rejects(failed.connect('host:123'), /not confirmed/);
});
async function tcpServer(t, protocol = 3) {
  const sockets = new Set();
  const server = net.createServer(socket => {
    sockets.add(socket); socket.on('close', () => sockets.delete(socket)); socket.on('error', () => {});
    const parser = new FrameParser(req => { const body = Buffer.from(JSON.stringify({ type: 'res', id: req.id, ok: true, payload: { protocol } })); const header = Buffer.alloc(4); header.writeUInt32BE(body.length); socket.write(Buffer.concat([header, body])); });
    socket.on('data', chunk => parser.push(chunk));
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(async () => { for (const socket of sockets) socket.destroy(); await new Promise(resolve => server.close(resolve)); });
  return server.address().port;
}
test('openBus creates tcp:0 forward, connects, and removes only its own port once', async t => {
  const port = await tcpServer(t); const calls = [];
  const adb = mockAdb((args, options, cb) => { calls.push(args); cb(null, args.includes('tcp:0') ? `${port}\n` : ''); });
  const bus = await adb.openBus('wifi:5555'); assert.equal(bus.hello.protocol, 3); await bus.close(); await bus.close();
  assert.deepEqual(calls, [['-s', 'wifi:5555', 'forward', 'tcp:0', 'localabstract:agentbus'], ['-s', 'wifi:5555', 'forward', '--remove', `tcp:${port}`]]);
});
test('failed handshake removes only the newly allocated forward', async t => {
  const port = await tcpServer(t, 2); const calls = [];
  const adb = mockAdb((args, options, cb) => { calls.push(args); cb(null, args.includes('tcp:0') ? `${port}` : ''); });
  await assert.rejects(adb.openBus('serial'), /protocol 3/);
  assert.deepEqual(calls[1], ['-s', 'serial', 'forward', '--remove', `tcp:${port}`]); assert.equal(calls.length, 2);
});
test('unknown forward allocation never triggers remove-all or guessed cleanup', async () => {
  const calls = []; const adb = mockAdb((args, options, cb) => { calls.push(args); cb(null, 'garbage'); });
  await assert.rejects(adb.openBus('serial'), /cannot safely identify/); assert.equal(calls.length, 1);
  await assert.rejects(adb.openBus('-bad')); assert.equal(calls.length, 1);
});
