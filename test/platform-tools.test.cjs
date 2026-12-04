'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { verifyArchive } = require('../scripts/fetch-platform-tools.cjs');
const lock = require('../scripts/platform-tools.lock.json');
test('archive verification enforces size, metadata SHA1 and project SHA256', () => {
  const data = Buffer.from('verified fixture');
  const pin = { size: data.length, sha1: crypto.createHash('sha1').update(data).digest('hex'), sha256: crypto.createHash('sha256').update(data).digest('hex') };
  assert.doesNotThrow(() => verifyArchive(data, pin));
  assert.throws(() => verifyArchive(Buffer.from('modified fixture'), pin), /size|sha/);
  assert.throws(() => verifyArchive(data, { ...pin, sha1: '0'.repeat(40) }), /sha1/);
  assert.throws(() => verifyArchive(data, { ...pin, sha256: '0'.repeat(64) }), /sha256/);
});
test('locked platform-tools use fixed official HTTPS URLs and complete pins', () => {
  for (const platform of ['macos', 'windows']) {
    const pin = lock[platform]; const url = new URL(pin.url);
    assert.equal(url.origin, 'https://dl.google.com'); assert.ok(!pin.url.includes('latest'));
    assert.match(pin.sha1, /^[a-f0-9]{40}$/); assert.match(pin.sha256, /^[a-f0-9]{64}$/);
    assert.ok(pin.size > 0); assert.ok(pin.url.includes(lock.version));
  }
});
