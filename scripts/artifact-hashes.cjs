'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const root = path.resolve(__dirname, '..');
const directory = path.join(root, 'release');
const version = require('../package.json').version;
const artifacts = [`Amoo Bridge-${version}-Setup-x64.exe`, `Amoo Bridge-${version}-x64.zip`];
function hash(file) { return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex'); }
function generate() {
  const lines = artifacts.map(name => {
    const file = path.join(directory, name);
    if (!fs.statSync(file).size) throw new Error(`Empty artifact: ${name}`);
    return `${hash(file)}  ${name}`;
  });
  fs.writeFileSync(path.join(directory, 'SHA256SUMS.txt'), lines.join('\n') + '\n');
  console.log(lines.join('\n'));
}
function check() {
  const lines = fs.readFileSync(path.join(directory, 'SHA256SUMS.txt'), 'utf8').trim().split(/\r?\n/);
  if (lines.length !== artifacts.length) throw new Error('Unexpected artifact manifest');
  for (const name of artifacts) {
    const entry = lines.find(line => line.slice(66) === name);
    if (!entry || !/^[a-f0-9]{64}  /.test(entry) || hash(path.join(directory, name)) !== entry.slice(0, 64)) {
      throw new Error(`SHA256 verification failed: ${name}`);
    }
    console.log(`SHA256 OK: ${name}`);
  }
}
module.exports = { generate, check };
if (require.main === module) {
  if (process.argv.includes('--check')) check(); else generate();
}
