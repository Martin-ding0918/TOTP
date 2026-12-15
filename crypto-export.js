// 口令加密导出/导入：PBKDF2-SHA256 派生 + AES-256-GCM（WebCrypto，纯浏览器/Node 标准 API）。
const TOTP_SECURITY = (typeof module !== 'undefined' && module.exports)
  ? require('./security.js')
  : { isValidBase32Secret, isValidDomainPattern, normalizeHost };

const TOTP_ENC_FORMAT = 'totp-encrypted-v1';
const TOTP_ENC_VERSION = 1;
const TOTP_ENC_KDF = 'PBKDF2-SHA256';
const TOTP_ENC_ITERATIONS = 250000;
const TOTP_ENC_MIN_ITERATIONS = 100000;
const TOTP_ENC_MAX_ITERATIONS = 1000000;
const TOTP_ENC_SALT_BYTES = 16;
const TOTP_ENC_IV_BYTES = 12;
const TOTP_ENC_MAX_DATA_CHARS = 2 * 1024 * 1024;
const TOTP_ENC_MAX_PLAINTEXT_BYTES = 1024 * 1024;
const TOTP_MAX_SITES = 500;
const TOTP_MAX_DOMAINS_PER_SITE = 20;
const TOTP_MAX_SITE_NAME_LENGTH = 100;
const BASE64_RE = /^[A-Za-z0-9+/]+={0,2}$/;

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

function strictBase64ToBytes(text, expectedLength) {
  if (typeof text !== 'string' || !text || text.length > TOTP_ENC_MAX_DATA_CHARS) {
    throw new Error('invalid_encrypted_payload');
  }
  if (text.length % 4 !== 0 || !BASE64_RE.test(text)) {
    throw new Error('invalid_encrypted_payload');
  }
  let bytes;
  try {
    bytes = base64ToBytes(text);
  } catch (e) {
    throw new Error('invalid_encrypted_payload');
  }
  if (expectedLength !== null && bytes.length !== expectedLength) {
    throw new Error('invalid_encrypted_payload');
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
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('口令不能为空');
  if (!sites || typeof sites !== 'object' || Array.isArray(sites)) {
    throw new Error('invalid_sites');
  }
  const plain = new TextEncoder().encode(JSON.stringify(sites));
  if (plain.length > TOTP_ENC_MAX_PLAINTEXT_BYTES) throw new Error('export_too_large');
  const salt = crypto.getRandomValues(new Uint8Array(TOTP_ENC_SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(TOTP_ENC_IV_BYTES));
  const key = await deriveExportKey(passphrase, salt, TOTP_ENC_ITERATIONS);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, plain);
  return {
    format: TOTP_ENC_FORMAT,
    version: TOTP_ENC_VERSION,
    kdf: TOTP_ENC_KDF,
    iterations: TOTP_ENC_ITERATIONS,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipher))
  };
}

// 解密前先严格校验文件格式：版本、KDF、迭代次数上下限、salt/IV 长度、Base64 与大小上限。
async function decryptSites(payload, passphrase) {
  if (typeof passphrase !== 'string' || !passphrase) throw new Error('口令不能为空');
  if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
    throw new Error('invalid_encrypted_payload');
  }
  if (payload.format !== TOTP_ENC_FORMAT) throw new Error('unsupported_export_format');
  if (payload.version !== TOTP_ENC_VERSION) throw new Error('unsupported_export_version');
  if (payload.kdf !== TOTP_ENC_KDF) throw new Error('unsupported_kdf');
  if (!Number.isInteger(payload.iterations) ||
      payload.iterations < TOTP_ENC_MIN_ITERATIONS ||
      payload.iterations > TOTP_ENC_MAX_ITERATIONS) {
    throw new Error('invalid_iterations');
  }
  const salt = strictBase64ToBytes(payload.salt, TOTP_ENC_SALT_BYTES);
  const iv = strictBase64ToBytes(payload.iv, TOTP_ENC_IV_BYTES);
  const data = strictBase64ToBytes(payload.data, null);
  if (data.length <= 16) throw new Error('invalid_encrypted_payload');

  const key = await deriveExportKey(passphrase, salt, payload.iterations);
  const plain = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, key, data);
  if (plain.byteLength > TOTP_ENC_MAX_PLAINTEXT_BYTES) {
    throw new Error('decrypted_payload_too_large');
  }
  let parsed;
  try {
    parsed = JSON.parse(new TextDecoder().decode(plain));
  } catch (e) {
    throw new Error('invalid_encrypted_payload');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('invalid_encrypted_payload');
  }
  return parsed;
}

// 导入数据校验：站点名长度、Base32 密钥、域名字符与数量、站点数量上限。
function normalizeImportedSites(sites) {
  const out = {};
  if (!sites || typeof sites !== 'object' || Array.isArray(sites)) return out;
  let accepted = 0;
  for (const rawName of Object.keys(sites)) {
    if (accepted >= TOTP_MAX_SITES) break;
    const data = sites[rawName];
    if (!data || typeof data !== 'object' || Array.isArray(data)) continue;
    const name = typeof rawName === 'string' ? rawName.trim() : '';
    if (!name || name.length > TOTP_MAX_SITE_NAME_LENGTH) continue;
    if (out[name]) continue;
    if (!TOTP_SECURITY.isValidBase32Secret(data.secret)) continue;

    const domains = [];
    if (Array.isArray(data.domains)) {
      for (const rawDomain of data.domains) {
        if (typeof rawDomain !== 'string') continue;
        if (!TOTP_SECURITY.isValidDomainPattern(rawDomain)) continue;
        const domain = TOTP_SECURITY.normalizeHost(rawDomain);
        if (domains.indexOf(domain) === -1) domains.push(domain);
        if (domains.length >= TOTP_MAX_DOMAINS_PER_SITE) break;
      }
    }

    out[name] = {
      secret: data.secret.trim().toUpperCase(),
      domains: domains,
      createdAt: (typeof data.createdAt === 'string' && data.createdAt)
        ? data.createdAt
        : new Date().toISOString()
    };
    accepted++;
  }
  return out;
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TOTP_ENC_FORMAT,
    TOTP_ENC_VERSION,
    TOTP_ENC_KDF,
    TOTP_ENC_ITERATIONS,
    TOTP_ENC_MIN_ITERATIONS,
    TOTP_ENC_MAX_ITERATIONS,
    TOTP_ENC_SALT_BYTES,
    TOTP_ENC_IV_BYTES,
    TOTP_MAX_SITES,
    TOTP_MAX_DOMAINS_PER_SITE,
    bytesToBase64,
    base64ToBytes,
    encryptSites,
    decryptSites,
    normalizeImportedSites
  };
}
