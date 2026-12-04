'use strict';
const path = require('node:path');
const fs = require('node:fs/promises');
const { constants } = require('node:fs');
const { execFile } = require('node:child_process');
const net = require('node:net');
const { AgentBus } = require('./agentbus.cjs');

async function discoverAdb({ adbPath, resourcesPath, env = process.env, platform = process.platform } = {}) {
  const executable = platform === 'win32' ? 'adb.exe' : 'adb';
  const usable = async candidate => {
    try { return (await fs.stat(candidate)).isFile() && await fs.access(candidate, platform === 'win32' ? constants.F_OK : constants.X_OK).then(() => true); }
    catch { return false; }
  };
  if (adbPath !== undefined) {
    if (typeof adbPath !== 'string' || !adbPath.trim()) throw new TypeError('adbPath must be an executable file path');
    const configured = path.resolve(adbPath);
    if (!await usable(configured)) throw new Error(`Configured adb is not executable: ${configured}`);
    return configured;
  }
  const candidates = [];
  if (resourcesPath) for (const parts of [['platform-tools'], ['tools', 'platform-tools'], ['adb', 'platform-tools'], ['adb'], ['bin'], []]) candidates.push(path.join(resourcesPath, ...parts, executable));
  for (const root of [env.ANDROID_SDK_ROOT, env.ANDROID_HOME]) if (root) candidates.push(path.join(root, 'platform-tools', executable));
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) candidates.push(path.join(env.LOCALAPPDATA, 'Android', 'Sdk', 'platform-tools', executable));
    const scoopRoots = [env.SCOOP, env.USERPROFILE && path.join(env.USERPROFILE, 'scoop'), env.SCOOP_GLOBAL, env.ProgramData && path.join(env.ProgramData, 'scoop')].filter(Boolean);
    for (const root of scoopRoots) {
      candidates.push(path.join(root, 'apps', 'adb', 'current', 'platform-tools', executable));
      candidates.push(path.join(root, 'apps', 'adb', 'current', executable));
      candidates.push(path.join(root, 'shims', executable));
    }
    const chocolatey = env.ChocolateyInstall || (env.ProgramData && path.join(env.ProgramData, 'chocolatey')) || 'C:\\ProgramData\\chocolatey';
    candidates.push(path.join(chocolatey, 'bin', executable));
    candidates.push(path.join(chocolatey, 'lib', 'adb', 'tools', 'platform-tools', executable));
    candidates.push(path.join(chocolatey, 'lib', 'adb', 'tools', executable));
  }
  // Empty PATH entries (the working directory) are deliberately not searched.
  const pathValue = env.PATH ?? env.Path ?? '';
  for (const directory of pathValue.split(platform === 'win32' ? ';' : ':').filter(Boolean)) candidates.push(path.join(directory, executable));
  for (const candidate of [...new Set(candidates)]) if (await usable(candidate)) return path.resolve(candidate);
  throw new Error('ADB not found: configure adbPath, bundle platform-tools, or set ANDROID_SDK_ROOT/ANDROID_HOME/PATH');
}
function validateAddress(address) {
  if (typeof address !== 'string' || address.length > 300 || /\s/.test(address)) throw new TypeError('Explicit host:port address required');
  const match = /^(?:\[([^\]]+)\]|([^:]+)):(\d{1,5})$/.exec(address);
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 65535) throw new TypeError('Explicit host:port address required (port 1..65535)');
  if (match[1]) { if (net.isIP(match[1]) !== 6) throw new TypeError('Invalid bracketed IPv6 address'); }
  else {
    const host = match[2];
    if (!net.isIP(host) && (!/^[a-zA-Z0-9](?:[a-zA-Z0-9.-]*[a-zA-Z0-9])?$/.test(host) || host.length > 253 || host.split('.').some(label => !label || label.length > 63 || label.startsWith('-') || label.endsWith('-')) || /^[\d.]+$/.test(host))) throw new TypeError('Invalid address host');
  }
  return address;
}
function parseDevices(stdout) {
  return stdout.split(/\r?\n/).map(line => line.trim()).filter(line => line && !line.startsWith('List of devices') && !line.startsWith('*')).map(line => {
    const [serial, state, ...fields] = line.split(/\s+/);
    if (!serial || !state) return null;
    const details = {};
    for (const field of fields) { const colon = field.indexOf(':'); if (colon > 0) details[field.slice(0, colon)] = field.slice(colon + 1); }
    return { serial, state, product: details.product || '', model: details.model || '', device: details.device || '', transportId: details.transport_id || '', wireless: serial.includes(':') || serial.includes('_adb-tls-'), details };
  }).filter(Boolean);
}
class Adb {
  constructor(options = {}) {
    this.options = options; this.execFile = options.execFile || execFile;
    this.timeoutMs = options.timeoutMs ?? 15000; this.maxBuffer = options.maxBuffer ?? 1024 * 1024;
    for (const value of [this.timeoutMs, this.maxBuffer]) if (!Number.isInteger(value) || value < 1 || value > 2147483647) throw new TypeError('timeoutMs/maxBuffer must be positive bounded integers');
    this.pathPromise = null;
  }
  discover() {
    if (!this.pathPromise) this.pathPromise = discoverAdb(this.options).catch(error => { this.pathPromise = null; throw error; });
    return this.pathPromise;
  }
  async run(args, options = {}) {
    const executable = await this.discover();
    const timeout = options.timeoutMs ?? this.timeoutMs;
    if (!Number.isInteger(timeout) || timeout < 1 || timeout > 2147483647) throw new TypeError('Invalid timeoutMs');
    return new Promise((resolve, reject) => {
      this.execFile(executable, args, { windowsHide: true, encoding: 'utf8', timeout, maxBuffer: this.maxBuffer, shell: false }, (error, stdout = '', stderr = '') => {
        if (error) {
          const result = new Error(`ADB command failed (${args[0] || 'unknown'}): ${String(stderr || error.message).slice(0, 4096)}`, { cause: error });
          result.code = error.code; result.stdout = String(stdout).slice(0, this.maxBuffer); result.stderr = String(stderr).slice(0, this.maxBuffer); reject(result);
        } else resolve(String(stdout));
      });
    });
  }
  async devices() { return parseDevices(await this.run(['devices', '-l'])); }
  async pair(address, code) {
    validateAddress(address);
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) throw new TypeError('Pairing code must contain exactly six digits');
    const output = await this.run(['pair', address, code], { timeoutMs: 30000 });
    if (!/successfully paired/i.test(output)) throw new Error(`ADB pairing not confirmed: ${output.slice(0, 4096)}`);
    return output.trim();
  }
  async connect(address) {
    validateAddress(address);
    const output = await this.run(['connect', address], { timeoutMs: 30000 });
    if (!/(?:already )?connected to /i.test(output) || /cannot|unable|failed/i.test(output)) throw new Error(`ADB connection not confirmed: ${output.slice(0, 4096)}`);
    return output.trim();
  }
  async openBus(serial, options = {}) {
    if (typeof serial !== 'string' || !serial || serial.startsWith('-') || /[\s\x00-\x1f\x7f]/.test(serial)) throw new TypeError('An explicit device serial is required');
    const output = await this.run(['-s', serial, 'forward', 'tcp:0', 'localabstract:agentbus']);
    const port = Number(output.trim());
    if (!/^\d+$/.test(output.trim()) || !Number.isInteger(port) || port < 1 || port > 65535) throw new Error('ADB did not return an allocated forward port; cannot safely identify a forward to remove');
    let cleanupPromise;
    const cleanup = () => {
      if (!cleanupPromise) cleanupPromise = this.run(['-s', serial, 'forward', '--remove', `tcp:${port}`]).then(() => undefined);
      return cleanupPromise;
    };
    try { return await AgentBus.connect(port, { ...options, cleanup }); }
    catch (error) { try { await cleanup(); } catch (cleanupError) { error.cleanupError = cleanupError; } throw error; }
  }
}
module.exports = { Adb, discoverAdb, parseDevices, validateAddress };
