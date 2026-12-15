// 域名匹配与输入校验：只接受精确主机、明确的子域名边界，以及前导 `*.` 通配符。
function normalizeHost(host) {
  return String(host || '').trim().toLowerCase().replace(/\.$/, '');
}

const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;

function isValidHost(host) {
  const h = normalizeHost(host);
  if (!h || h.length > 253 || h.includes('*')) return false;
  const labels = h.split('.');
  if (labels.some((label) => !HOST_LABEL_RE.test(label))) return false;
  return true;
}

// 允许的 pattern：example.com / *.example.com；其它任何含 `*` 的写法都拒绝。
function isValidDomainPattern(pattern) {
  if (typeof pattern !== 'string') return false;
  const p = normalizeHost(pattern);
  if (!p) return false;
  if (p.includes('*')) {
    if (!p.startsWith('*.')) return false;
    return isValidHost(p.slice(2));
  }
  return isValidHost(p);
}

// Base32 密钥：A-Z、2-7，允许尾部填充 `=`；长度 8..128（去掉填充后）。
function isValidBase32Secret(secret) {
  if (typeof secret !== 'string') return false;
  const s = secret.trim().toUpperCase();
  if (!/^[A-Z2-7]+={0,6}$/.test(s)) return false;
  const raw = s.replace(/=+$/, '');
  return raw.length >= 8 && raw.length <= 128;
}

// host 是否等于 pattern，或是 pattern 的子域名
function hostMatches(pattern, host) {
  const p = normalizeHost(pattern);
  const h = normalizeHost(host);
  if (!p || !h) return false;
  if (h === p) return true;
  return h.endsWith('.' + p);
}

function matchDomain(currentDomain, pattern) {
  const h = normalizeHost(currentDomain);
  if (!h || !isValidHost(h)) return false;
  if (!isValidDomainPattern(pattern)) return false;
  const p = normalizeHost(pattern);
  if (p.startsWith('*.')) {
    // *.example.com 只匹配其子域名，不匹配 example.com 本身
    const base = p.slice(2);
    return h !== base && hostMatches(base, h);
  }
  return hostMatches(p, h);
}

function isSiteAuthHost(host, site) {
  if (!isValidHost(host) || !isValidDomainPattern(site)) return false;
  return hostMatches(site, host);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    normalizeHost,
    isValidHost,
    isValidDomainPattern,
    isValidBase32Secret,
    hostMatches,
    matchDomain,
    isSiteAuthHost
  };
}
