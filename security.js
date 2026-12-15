// 域名匹配：只接受精确主机或明确的子域名边界，避免 github.com.evil.example / notgithub.com 命中。
function normalizeHost(host) {
  return String(host || '').trim().toLowerCase().replace(/\.$/, '');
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
  const p = normalizeHost(pattern);
  if (!p || !normalizeHost(currentDomain)) return false;
  // 只处理主机名形式，不接受路径/空格/协议
  if (/[\s/:]/.test(p)) return false;

  if (p.includes('*')) {
    if (p.startsWith('*.')) {
      // *.example.com 只匹配其子域名，不匹配 example.com 本身
      return hostMatches(p.slice(2), currentDomain) &&
        normalizeHost(currentDomain) !== normalizeHost(p.slice(2));
    }
    const escaped = p
      .replace(/[.+?^${}()|[\]\\]/g, '\\$&')
      .replace(/\*/g, '[a-z0-9.-]*');
    return new RegExp('^' + escaped + '$', 'i').test(normalizeHost(currentDomain));
  }
  return hostMatches(p, currentDomain);
}

function isSiteAuthHost(host, site) {
  return hostMatches(site, host);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = { normalizeHost, hostMatches, matchDomain, isSiteAuthHost };
}
