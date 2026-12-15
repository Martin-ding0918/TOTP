// 后台脚本：启动时把旧版 chrome.storage.sync 的站点数据迁移到 chrome.storage.local（只迁一次）
importScripts('storage.js');

async function runMigration() {
  try {
    await migrateSitesFromSyncOnce();
  } catch (e) {
    // 迁移失败不影响扩展启动；下次启动会重试
  }
}

chrome.runtime.onInstalled.addListener(() => {
  console.log('TOTP验证码助手已安装/更新');
  runMigration();
});
chrome.runtime.onStartup.addListener(runMigration);
runMigration();
