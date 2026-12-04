'use strict';
const fs = require('node:fs');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
function verifyAdb(directory = path.join(root, 'vendor', 'platform-tools')) {
  for (const name of ['adb.exe', 'AdbWinApi.dll', 'AdbWinUsbApi.dll']) {
    const file = path.join(directory, name);
    const fd = fs.openSync(file, 'r');
    try {
      const signature = Buffer.alloc(2);
      if (fs.readSync(fd, signature, 0, 2, 0) !== 2 || signature.toString('ascii') !== 'MZ') {
        throw new Error(`${file}: expected a real Windows PE binary`);
      }
    } finally { fs.closeSync(fd); }
  }
  if (!['NOTICE.txt', 'NOTICE'].some(name => fs.existsSync(path.join(directory, name)))) {
    throw new Error('Platform-tools must include its upstream NOTICE.txt or NOTICE');
  }
  if (process.platform !== 'win32') {
    throw new Error('Release ADB verification must run on Windows (Linux cannot execute adb.exe).');
  }
  const version = execFileSync(path.join(directory, 'adb.exe'), ['version'], {
    encoding: 'utf8', timeout: 15000, windowsHide: true
  });
  if (!/Android Debug Bridge version\s+\d/.test(version)) throw new Error('adb version smoke failed');
  console.log(version.trim());
  return directory;
}
module.exports = verifyAdb;
if (require.main === module) {
  try { verifyAdb(process.argv[2] && path.resolve(process.argv[2])); }
  catch (error) {
    const message = `${error.stack ?? error.message}\nstdout: ${error.stdout ?? ''}\nstderr: ${error.stderr ?? ''}`;
    console.error(message);
    if (process.env.GITHUB_ACTIONS) console.error(`::error title=Native ADB verification::${message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
    process.exitCode = 1;
  }
}
