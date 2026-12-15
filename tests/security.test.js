const test = require('node:test');
const assert = require('node:assert');
const { matchDomain, hostMatches, isSiteAuthHost } = require('../security.js');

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
