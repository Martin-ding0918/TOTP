const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');

test('secrets are not written into DOM attributes', () => {
  assert.equal(read('content.js').includes('dataset.secret'), false);
  assert.equal(read('content.js').includes('data-secret'), false);
  assert.equal(read('popup.js').includes('data-secret'), false);
  assert.equal(read('popup.js').includes('dataset.secret'), false);
});

test('no chrome.storage.sync usage in runtime code', () => {
  for (const f of ['content.js', 'popup.js', 'options.js']) {
    assert.equal(read(f).includes('storage.sync'), false, f);
  }
});

test('no innerHTML assignments left in options/content/popup', () => {
  for (const f of ['content.js', 'popup.js', 'options.js']) {
    assert.equal(/\.innerHTML\s*=/.test(read(f)), false, f);
  }
});

test('no secret/verification-code logging', () => {
  const files = ['content.js', 'popup.js', 'options.js', 'background.js', 'storage.js'];
  for (const f of files) {
    const src = read(f);
    for (const line of src.split('\n')) {
      if (!/console\.(log|warn|error)\(/.test(line)) continue;
      assert.equal(
        /\b(code|secret|password|passphrase|token)\b/i.test(line),
        false,
        `${f}: ${line.trim()}`
      );
    }
  }
});

test('manifest wires security/storage scripts before content.js', () => {
  const m = JSON.parse(read('manifest.json'));
  const js = m.content_scripts[0].js;
  assert.ok(js.indexOf('security.js') < js.indexOf('content.js'));
  assert.ok(js.indexOf('storage.js') < js.indexOf('content.js'));
});

test('dead content_new.js is gone', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'content_new.js')), false);
});
