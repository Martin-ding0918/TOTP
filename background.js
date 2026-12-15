// 后台脚本（MV3 service worker）：
// - 是 chrome.storage 的唯一读写方，所有操作经 storage.js 的串行队列执行
// - 启动时把旧版 chrome.storage.sync 的数据合并到 local（只合并 + 打本地标记，不删除 sync）
self.TOTP_BACKGROUND_CONTEXT = true;
importScripts('storage.js');

const storageService = self.TOTP_STORAGE_SERVICE || initializeStorageBackground(chrome);

function runMigration() {
  // 迁移失败不影响扩展启动；下次操作/启动会重试，数据仍在 sync 里
  storageService.migrate().catch(() => {});
}

chrome.runtime.onInstalled.addListener(() => {
  console.log('TOTP验证码助手已安装/更新');
  runMigration();
});
chrome.runtime.onStartup.addListener(runMigration);

// 宿主页面不提供站点表单，只发消息请求打开扩展设置页
chrome.runtime.onMessage.addListener((request) => {
  if (!request || request.type !== 'TOTP_OPEN_OPTIONS') return false;
  chrome.tabs.create({ url: chrome.runtime.getURL('options.html') });
  return false;
});

runMigration();
