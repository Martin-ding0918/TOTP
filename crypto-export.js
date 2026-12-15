// 口令加密导出/导入：PBKDF2-SHA256 派生 + AES-256-GCM（WebCrypto，纯浏览器/Node 标准 API）。
const TOTP_ENC_FORMAT = 'totp-encrypted-v1';
const TOTP_ENC_ITERATIONS = 250000;

function bytesToBase64(bytes) {
  let binary = '';
  for (let i = 0; i < bytes.length; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToBytes(text) {
  const binary = atob(String(text || ''));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function deriveExportKey(passphrase, salt, iterations) {
  const encoder = new TextEncoder();
  const material = await crypto.subtle.importKey(
    'raw', encoder.encode(passphrase), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt, iterations, hash: 'SHA-256' },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt']);
}

async function encryptSites(sites, passphrase) {
  if (!passphrase) throw new Error('口令不能为空');
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveExportKey(passphrase, salt, TOTP_ENC_ITERATIONS);
  const plain = new TextEncoder().encode(JSON.stringify(sites));
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return {
    format: TOTP_ENC_FORMAT,
    version: 1,
    kdf: 'PBKDF2-SHA256',
    iterations: TOTP_ENC_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipher))
  };
}

async function decryptSites(payload, passphrase) {
  if (!payload || payload.format !== TOTP_ENC_FORMAT) {
    throw new Error('不支持的加密导出格式');
  }
  const salt = base64ToBytes(payload.salt);
  const iv = base64ToBytes(payload.iv);
  const key = await deriveExportKey(passphrase, salt, payload.iterations || TOTP_ENC_ITERATIONS);
  const plain = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv }, key, base64ToBytes(payload.data));
  return JSON.parse(new TextDecoder().decode(plain));
}

// 导入数据的基本校验：site 必须是对象，secret 必须是字符串
function normalizeImportedSites(sites) {
  const out = {};
  if (!sites || typeof sites !== 'object' || Array.isArray(sites)) return out;
  for (const [name, data] of Object.entries(sites)) {
    if (!data || typeof data !== 'object') continue;
    if (typeof data.secret !== 'string' || !data.secret) continue;
    out[name] = {
      secret: data.secret,
      domains: Array.isArray(data.domains) ? data.domains.filter(d => typeof d === 'string') : [],
      createdAt: data.createdAt || new Date().toISOString()
    };
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TOTP_ENC_FORMAT,
    TOTP_ENC_ITERATIONS,
    bytesToBase64,
    base64ToBytes,
    encryptSites,
    decryptSites,
    normalizeImportedSites
  };
}
