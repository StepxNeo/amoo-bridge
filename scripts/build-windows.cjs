'use strict';
const path = require('node:path');
const fs = require('node:fs');
const { spawnSync } = require('node:child_process');
const verifyAdb = require('./verify-adb.cjs');
const root = path.resolve(__dirname, '..');
if (process.platform !== 'win32') throw new Error('build:win must run on Windows; use Windows CI.');
if (!fs.existsSync(path.join(root, 'desktop', 'main.cjs'))) throw new Error('Missing desktop/main.cjs');
verifyAdb();
const cli = require.resolve('electron-builder/cli.js');
const result = spawnSync(process.execPath, [cli, '--win', 'nsis', 'zip', '--x64', '--publish', 'never'], {
  cwd: root, stdio: 'inherit', env: { ...process.env, CSC_IDENTITY_AUTO_DISCOVERY: 'false' }
});
if (result.error) throw result.error;
if (result.status !== 0) process.exit(result.status || 1);
require('./artifact-hashes.cjs').generate();
