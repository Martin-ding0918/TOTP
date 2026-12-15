const test = require('node:test');
const assert = require('node:assert');
const { encryptSites, decryptSites, normalizeImportedSites, TOTP_ENC_FORMAT } = require('../crypto-export.js');

const SITES = {
  GitHub: { secret: 'JBSWY3DPEHPK3PXP', domains: ['github.com'], createdAt: '2026-01-01T00:00:00Z' },
  GitLab: { secret: 'GEZDGNBVGY3TQOJQ', domains: ['gitlab.com'], createdAt: '2026-01-01T00:00:00Z' }
};

test('encrypt/decrypt roundtrip', async () => {
  const payload = await encryptSites(SITES, 'correct horse battery staple');
  assert.equal(payload.format, TOTP_ENC_FORMAT);
  assert.ok(payload.iterations >= 100000);
  assert.ok(!JSON.stringify(payload).includes('JBSWY3DPEHPK3PXP'));
  const back = await decryptSites(payload, 'correct horse battery staple');
  assert.deepEqual(back, SITES);
});

test('wrong passphrase fails cleanly', async () => {
  const payload = await encryptSites(SITES, 'passphrase-one');
  await assert.rejects(() => decryptSites(payload, 'passphrase-two'));
});

test('tampered payload fails', async () => {
  const payload = await encryptSites(SITES, 'passphrase-one');
  payload.data = payload.data.slice(0, -4) + 'AAAA';
  await assert.rejects(() => decryptSites(payload, 'passphrase-one'));
});

test('normalizeImportedSites rejects junk and normalizes fields', () => {
  const out = normalizeImportedSites({
    ok: { secret: 'ABC', domains: ['a.com', 123] },
    bad1: { secret: '' },
    bad2: { domains: ['x'] },
    bad3: 'nope'
  });
  assert.deepEqual(Object.keys(out), ['ok']);
  assert.deepEqual(out.ok.domains, ['a.com']);
  assert.ok(out.ok.createdAt);
  assert.equal(typeof normalizeImportedSites(null), 'object');
});
