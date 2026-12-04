'use strict';
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const verifyAdb = require('./verify-adb.cjs');
if (process.platform !== 'win32') throw new Error('Electron smoke must run on Windows.');
const root = path.resolve(__dirname, '..');
const executable = process.argv[2] ? path.resolve(process.argv[2]) : path.join(root, 'release', 'win-unpacked', 'Amoo Bridge.exe');
verifyAdb(path.join(path.dirname(executable), 'resources', 'tools', 'platform-tools'));
const env = { ...process.env };
delete env.ELECTRON_RUN_AS_NODE;
const result = spawnSync(executable, ['--version'], { encoding: 'utf8', timeout: 20000, windowsHide: true, env });
if (result.error) throw result.error;
const output = `${result.stdout || ''}\n${result.stderr || ''}`;
const version = require('../package.json').version;
if (result.status !== 0 || !output.split(/\r?\n/).some(line => line.trim() === version)) {
  throw new Error(`--version smoke failed (exit ${result.status}): ${output}`);
}
console.log(`Electron ${executable}: --version ${version} OK`);
