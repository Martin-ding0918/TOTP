const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.join(__dirname, '..');
const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
const RUNTIME_JS = ['content.js', 'popup.js', 'options.js', 'background.js', 'storage.js', 'crypto-export.js', 'security.js'];

test('secrets are not written into DOM attributes', () => {
  assert.equal(read('content.js').includes('dataset.secret'), false);
  assert.equal(read('content.js').includes('data-secret'), false);
  assert.equal(read('popup.js').includes('data-secret'), false);
  assert.equal(read('popup.js').includes('dataset.secret'), false);
});

test('host content script never creates site forms or inputs that hold a secret', () => {
  const src = read('content.js');
  // 阻塞 1 的修法：编辑/添加入口全部移到 options.html，宿主页面只保留验证码面板与设置页提示
  for (const banned of [
    'site-secret-input', 'site-name-input', 'site-domain-input',
    'createAddSitePanel', 'createEditSitePanel', 'createFieldGroup',
    'saveSiteFromPanel', 'deleteSiteFromPanel'
  ]) {
    assert.equal(src.includes(banned), false, `${banned} should not exist in content.js`);
  }
  assert.equal(src.includes('totpSaveSites'), false);
  assert.equal(/\b(secret|siteData\.secret|data\.secret)\b[^\n]*\.value\s*=/.test(src), false);
  assert.ok(src.includes('showManageHintPanel'));
  assert.ok(src.includes('TOTP_OPEN_OPTIONS'));
});

test('options edit form does not prefill the existing secret', () => {
  const src = read('options.js');
  assert.ok(src.includes("makeFormGroup('TOTP密钥', `edit-secret-${siteName}`, '', '留空表示不修改')"));
  assert.equal(src.includes("makeFormGroup('TOTP密钥', `edit-secret-${siteName}`, siteData.secret"), false);
});

test('incomplete Google account warning does not log the account object', () => {
  const src = read('options.js');
  for (const line of src.split('\n')) {
    if (!/console\.(log|warn|error)\(/.test(line)) continue;
    assert.equal(/,\s*account\s*\)/.test(line), false, line.trim());
    assert.equal(/\(\s*account\s*\)/.test(line), false, line.trim());
    assert.equal(/JSON\.stringify\([^)]*account/.test(line), false, line.trim());
  }
  assert.ok(src.includes('条目信息不完整，已跳过，序号='));
});

test('no chrome.storage.sync usage in runtime code outside storage.js', () => {
  const stripLineComments = (s) => s.replace(/\/\/[^\n]*/g, '');
  for (const f of ['content.js', 'popup.js', 'options.js', 'background.js']) {
    assert.equal(stripLineComments(read(f)).includes('storage.sync'), false, f);
  }
});

test('background is the storage owner and handles open-options requests', () => {
  const bg = read('background.js');
  assert.ok(bg.includes('TOTP_BACKGROUND_CONTEXT'));
  assert.ok(bg.includes('initializeStorageBackground'));
  assert.ok(bg.includes('TOTP_OPEN_OPTIONS'));
  const st = read('storage.js');
  assert.ok(st.includes('onMessage.addListener'));
  assert.equal(st.includes('self.TOTP_STORAGE_SERVICE = initializeStorageBackground'), true);
});

test('sync cleanup and backup restore are explicit options-page operations', () => {
  const html = read('options.html');
  assert.ok(html.includes('id="clear-sync-btn"'));
  assert.ok(html.includes('id="restore-backup-btn"'));
  assert.ok(html.includes('id="storage-status"'));
  assert.ok(html.includes('迁移只会把旧版同步数据合并到本机，不会自动删除同步数据'));
  const js = read('options.js');
  assert.ok(js.includes('totpClearSyncSites'));
  assert.ok(js.includes('totpRestoreBackup'));
  assert.ok(js.includes('totpBackupSites(current)'));
});

test('no innerHTML assignments left anywhere in extension scripts/pages', () => {
  for (const f of RUNTIME_JS) {
    assert.equal(/\.innerHTML\s*=/.test(read(f)), false, f);
  }
  for (const f of ['options.html', 'popup.html', 'test.html']) {
    assert.equal(/\.innerHTML\s*=/.test(read(f)), false, f);
  }
  assert.equal(/innerHTML\s*=/.test(read('test.html')), false);
});

test('no secret/verification-code logging', () => {
  const files = RUNTIME_JS;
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

test('options page loads security.js before crypto-export.js and popup loads it before popup.js', () => {
  const options = read('options.html');
  assert.ok(options.indexOf('security.js') > -1);
  assert.ok(options.indexOf('security.js') < options.indexOf('crypto-export.js'));
  const popup = read('popup.html');
  assert.ok(popup.indexOf('security.js') > -1);
  assert.ok(popup.indexOf('security.js') < popup.indexOf('popup.js'));
});

test('dead/legacy test pages are gone', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'content_new.js')), false);
  assert.equal(fs.existsSync(path.join(ROOT, 'popup_simple.html')), false);
});
