const test = require('node:test');
const assert = require('node:assert');
const {
  matchDomain,
  hostMatches,
  isSiteAuthHost,
  isValidDomainPattern,
  isValidBase32Secret
} = require('../security.js');

test('exact host and subdomain match', () => {
  assert.equal(matchDomain('github.com', 'github.com'), true);
  assert.equal(matchDomain('www.github.com', 'github.com'), true);
  assert.equal(matchDomain('a.b.github.com', 'github.com'), true);
});

test('lookalike hosts must not match', () => {
  assert.equal(matchDomain('notgithub.com', 'github.com'), false);
  assert.equal(matchDomain('github.com.evil.example', 'github.com'), false);
  assert.equal(matchDomain('evilgithub.com', 'github.com'), false);
  assert.equal(matchDomain('gist.github.com.evil.example', 'github.com'), false);
});

test('wildcard subdomain matching', () => {
  assert.equal(matchDomain('sub.github.com', '*.github.com'), true);
  assert.equal(matchDomain('a.b.github.com', '*.github.com'), true);
  assert.equal(matchDomain('github.com', '*.github.com'), false);
  assert.equal(matchDomain('evilgithub.com', '*.github.com'), false);
  assert.equal(matchDomain('sub.github.com.evil.example', '*.github.com'), false);
});

test('only a leading *. wildcard is allowed', () => {
  assert.equal(matchDomain('anything.example', '*'), false);
  assert.equal(matchDomain('notgithub.com', '*github.com'), false);
  assert.equal(matchDomain('github.com', '*github.com'), false);
  assert.equal(matchDomain('a.github.com', '*github.com'), false);
  assert.equal(matchDomain('a.b.example.com', '*.*.example.com'), false);
  assert.equal(matchDomain('a-b.example.com', 'a*b.example.com'), false);
  assert.equal(isValidDomainPattern('*'), false);
  assert.equal(isValidDomainPattern('*github.com'), false);
  assert.equal(isValidDomainPattern('git*ub.com'), false);
  assert.equal(isValidDomainPattern('*.github.com'), true);
  assert.equal(isValidDomainPattern('github.com'), true);
});

test('domain validation rejects paths/underscores/empty labels', () => {
  assert.equal(isValidDomainPattern('github.com/login'), false);
  assert.equal(isValidDomainPattern('github..com'), false);
  assert.equal(isValidDomainPattern('git_hub.com'), false);
  assert.equal(isValidDomainPattern('-github.com'), false);
  assert.equal(isValidDomainPattern(''), false);
});

test('case and trailing dot are normalized', () => {
  assert.equal(matchDomain('WWW.GitHub.com', 'github.com'), true);
  assert.equal(matchDomain('github.com.', 'github.com'), true);
});

test('patterns with path/space/protocol are rejected', () => {
  assert.equal(matchDomain('github.com', 'https://github.com'), false);
  assert.equal(matchDomain('github.com', 'github.com/login'), false);
  assert.equal(matchDomain('github.com', 'github.com extra'), false);
});

test('empty values never match', () => {
  assert.equal(matchDomain('', 'github.com'), false);
  assert.equal(matchDomain('github.com', ''), false);
  assert.equal(hostMatches('', 'github.com'), false);
});

test('auth host list uses boundary matching', () => {
  assert.equal(isSiteAuthHost('github.com', 'github.com'), true);
  assert.equal(isSiteAuthHost('login.github.com', 'github.com'), true);
  assert.equal(isSiteAuthHost('notgithub.com', 'github.com'), false);
});

test('base32 secret validation accepts valid secrets and rejects junk', () => {
  assert.equal(isValidBase32Secret('JBSWY3DPEHPK3PXP'), true);
  assert.equal(isValidBase32Secret('jbsw y3dp ehpk 3pxp'), false);
  assert.equal(isValidBase32Secret('JBSWY3DPEHPK3PXP='), true);
  assert.equal(isValidBase32Secret('JBSWY3DPEHPK3PX0'), false);
  assert.equal(isValidBase32Secret('ABC'), false);
  assert.equal(isValidBase32Secret(''), false);
  assert.equal(isValidBase32Secret(null), false);
  assert.equal(isValidBase32Secret('JBSWY3DPEHPK3PXP'.repeat(10)), false);
});
