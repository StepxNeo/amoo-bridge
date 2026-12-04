'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const os = require('node:os');
const crypto = require('node:crypto');
const { execFileSync } = require('node:child_process');
const lock = require('./platform-tools.lock.json');
function verifyArchive(bytes, pin) {
  if (bytes.length !== pin.size) throw new Error('ADB archive size mismatch');
  for (const algorithm of ['sha1', 'sha256']) if (crypto.createHash(algorithm).update(bytes).digest('hex') !== pin[algorithm]) throw new Error(`ADB archive ${algorithm} mismatch`);
}
async function main() {
  const index = process.argv.indexOf('--platform');
  const platform = index >= 0 ? process.argv[index + 1] : process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'macos' : '';
  const pin = lock[platform];
  if (!pin || !['windows', 'macos'].includes(platform)) throw new Error('Use --platform windows|macos on the corresponding native build runner');
  if (platform === 'windows' && process.platform !== 'win32' || platform === 'macos' && process.platform !== 'darwin') throw new Error('Archive extraction/verification must run on the target native platform');
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'amoo-adb-'));
  let stage = 'download';
  try {
    console.log(`Fetching ${platform} ${lock.version}: ${pin.url}`);
    const response = await fetch(pin.url, { signal: AbortSignal.timeout(120000) });
    if (!response.ok || new URL(response.url).hostname !== 'dl.google.com') throw new Error('Official ADB download failed or redirected off trusted host');
    stage = 'archive integrity';
    const bytes = Buffer.from(await response.arrayBuffer()); verifyArchive(bytes, pin);
    const archive = path.join(temp, 'platform-tools.zip'); await fs.writeFile(archive, bytes);
    const extracted = path.join(temp, 'extracted'); await fs.mkdir(extracted);
    stage = 'extract and native ADB verification';
    if (platform === 'windows') {
      // Literal paths cross via environment, never interpolate user values into shell code.
      execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:AMOO_ZIP -DestinationPath $env:AMOO_EXTRACT'], { env: { ...process.env, AMOO_ZIP: archive, AMOO_EXTRACT: extracted }, windowsHide: true, stdio: 'inherit', timeout: 60000 });
      execFileSync(process.execPath, [path.join(__dirname, 'verify-adb.cjs'), path.join(extracted, 'platform-tools')], { stdio: 'inherit', timeout: 30000 });
    } else {
      execFileSync('/usr/bin/ditto', ['-x', '-k', archive, extracted], { stdio: 'inherit', timeout: 60000 });
      const adb = path.join(extracted, 'platform-tools', 'adb');
      await fs.chmod(adb, 0o755);
      const archs = execFileSync('/usr/bin/lipo', ['-archs', adb], { encoding: 'utf8' });
      if (!archs.includes('arm64') || !archs.includes('x86_64')) throw new Error('Bundled Mac ADB must be universal');
      execFileSync(adb, ['version'], { stdio: 'inherit', timeout: 15000 });
      await fs.access(path.join(extracted, 'platform-tools', 'NOTICE.txt'));
    }
    const destination = path.resolve(__dirname, '..', 'vendor', 'platform-tools');
    await fs.mkdir(path.dirname(destination), { recursive: true });
    await fs.rm(destination, { recursive: true, force: true });
    await fs.cp(path.join(extracted, 'platform-tools'), destination, { recursive: true });
    await fs.writeFile(path.join(destination, 'AMOO_ARCHIVE_SOURCE.json'), JSON.stringify({ version: lock.version, ...pin, provenance: lock.provenance }, null, 2));
    console.log(`Verified ${platform} platform-tools ${lock.version}, SHA256 ${pin.sha256}`);
  } catch (error) {
    const message = `platform-tools ${platform}: ${stage}: ${error.stack ?? error.message}`;
    console.error(message);
    if (process.env.GITHUB_ACTIONS) console.error(`::error title=ADB ${stage}::${message.replace(/%/g, '%25').replace(/\r/g, '%0D').replace(/\n/g, '%0A')}`);
    throw error;
  } finally { await fs.rm(temp, { recursive: true, force: true }); }
}
module.exports = { verifyArchive };
if (require.main === module) main().catch(error => { console.error(error.message); process.exitCode = 1; });
