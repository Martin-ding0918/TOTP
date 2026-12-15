const test = require('node:test');
const assert = require('node:assert');
const TOTP = require('../totp.js');

const SECRET = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // ASCII "12345678901234567890"

function withTime(seconds, fn) {
  const original = Date.now;
  Date.now = () => seconds * 1000;
  try {
    return fn();
  } finally {
    Date.now = original;
  }
}

test('TOTP matches RFC 6238 SHA1 vectors', () => {
  // 向量来自 RFC 6238 Appendix B（SHA1, 8 digits）
  assert.equal(withTime(59, () => TOTP.generateTOTP(SECRET, 30, 8)), '94287082');
  assert.equal(withTime(1111111109, () => TOTP.generateTOTP(SECRET, 30, 8)), '07081804');
  assert.equal(withTime(1234567890, () => TOTP.generateTOTP(SECRET, 30, 8)), '89005924');
});

test('generateTOTP defaults to 6 digits', () => {
  const code = withTime(59, () => TOTP.generateTOTP(SECRET));
  assert.match(code, /^[0-9]{6}$/);
});

test('base32Decode ignores separators and is case-insensitive', () => {
  const a = TOTP.base32Decode('jbsw y3dp');
  const b = TOTP.base32Decode('JBSWY3DP');
  assert.deepEqual(Array.from(a), Array.from(b));
});
