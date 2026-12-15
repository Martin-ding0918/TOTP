const test = require('node:test');
const assert = require('node:assert');
const {
  encryptSites,
  decryptSites,
  normalizeImportedSites,
  TOTP_ENC_FORMAT,
  TOTP_ENC_ITERATIONS,
  TOTP_MAX_SITES
} = require('../crypto-export.js');

const SITES = {
  GitHub: { secret: 'JBSWY3DPEHPK3PXP', domains: ['github.com'], createdAt: '2026-01-01T00:00:00Z' },
  GitLab: { secret: 'GEZDGNBVGY3TQOJQ', domains: ['gitlab.com'], createdAt: '2026-01-01T00:00:00Z' }
};

test('encrypt/decrypt roundtrip', async () => {
  const payload = await encryptSites(SITES, 'correct horse battery staple');
  assert.equal(payload.format, TOTP_ENC_FORMAT);
  assert.equal(payload.version, 1);
  assert.equal(payload.kdf, 'PBKDF2-SHA256');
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

async function freshPayload() {
  return encryptSites(SITES, 'passphrase-one');
}

test('rejects unsupported format/version/kdf', async () => {
  const base = await freshPayload();
  await assert.rejects(() => decryptSites({ ...base, format: 'other' }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, version: 2 }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, kdf: 'scrypt' }, 'passphrase-one'));
  await assert.rejects(() => decryptSites(null, 'passphrase-one'));
  await assert.rejects(() => decryptSites([], 'passphrase-one'));
});

test('rejects out-of-range or non-integer iterations before running KDF', async () => {
  const base = await freshPayload();
  const started = Date.now();
  await assert.rejects(() => decryptSites({ ...base, iterations: 1e12 }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, iterations: 10 }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, iterations: 250000.5 }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, iterations: '250000' }, 'passphrase-one'));
  assert.ok(Date.now() - started < 2000, 'invalid iterations must be rejected without expensive work');
});

test('rejects wrong salt/iv lengths and malformed base64', async () => {
  const base = await freshPayload();
  const shortSalt = Buffer.alloc(8).toString('base64');
  const longSalt = Buffer.alloc(32).toString('base64');
  const shortIv = Buffer.alloc(8).toString('base64');
  await assert.rejects(() => decryptSites({ ...base, salt: shortSalt }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, salt: longSalt }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, iv: shortIv }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, iv: '!!!!' }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, data: 'not-base64' }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, data: '' }, 'passphrase-one'));
  await assert.rejects(() => decryptSites({ ...base, data: 'A'.repeat(3 * 1024 * 1024) }, 'passphrase-one'));
});

test('rejects missing passphrase', async () => {
  const base = await freshPayload();
  await assert.rejects(() => decryptSites(base, ''), /口令不能为空/);
  await assert.rejects(() => decryptSites(base, null), /口令不能为空/);
  await assert.rejects(() => encryptSites(SITES, ''), /口令不能为空/);
});

test('normalizeImportedSites filters invalid secrets and domains', () => {
  const out = normalizeImportedSites({
    ok: { secret: 'jbswy3dpehpk3pxp', domains: ['GitHub.com', 'bad domain', 'notgithub.com'] },
    badSecret: { secret: 'ABC', domains: ['example.com'] },
    badSecret2: { secret: 'JBSWY3DPEHPK3PX0', domains: ['example.com'] },
    badDomains: { secret: 'JBSWY3DPEHPK3PXP', domains: [123, 'bad_domain.com', 'example.com'] },
    bad3: 'nope',
    '': { secret: 'JBSWY3DPEHPK3PXP', domains: [] }
  });
  assert.deepEqual(Object.keys(out), ['ok', 'badDomains']);
  assert.equal(out.ok.secret, 'JBSWY3DPEHPK3PXP');
  assert.deepEqual(out.ok.domains, ['github.com', 'notgithub.com']);
  assert.deepEqual(out.badDomains.domains, ['example.com']);
  assert.ok(out.ok.createdAt);
  assert.equal(typeof normalizeImportedSites(null), 'object');
});

test('normalizeImportedSites caps site and domain counts', () => {
  const huge = {};
  for (let i = 0; i < TOTP_MAX_SITES + 50; i++) {
    huge['site' + i] = { secret: 'JBSWY3DPEHPK3PXP', domains: ['example.com'] };
  }
  assert.equal(Object.keys(normalizeImportedSites(huge)).length, TOTP_MAX_SITES);

  const manyDomains = [];
  for (let i = 0; i < 50; i++) manyDomains.push('d' + i + '.example.com');
  const out = normalizeImportedSites({
    big: { secret: 'JBSWY3DPEHPK3PXP', domains: manyDomains }
  });
  assert.equal(out.big.domains.length, 20);
});
