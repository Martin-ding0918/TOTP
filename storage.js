// 统一存储：站点数据只存 chrome.storage.local；首次运行自动把旧版 storage.sync 数据迁移过来。
const TOTP_SITES_KEY = 'totpSites';
const TOTP_MIGRATED_KEY = 'totpMigratedFromSync';

async function migrateSitesFromSyncOnce() {
  let migrated = false;
  try {
    const state = await chrome.storage.local.get([TOTP_MIGRATED_KEY]);
    migrated = !!state[TOTP_MIGRATED_KEY];
  } catch (e) {
    // 读不到标记就按未迁移处理
  }
  if (migrated) return;

  let syncSites = {};
  try {
    const sync = await chrome.storage.sync.get([TOTP_SITES_KEY]);
    syncSites = (sync && sync[TOTP_SITES_KEY]) || {};
  } catch (e) {
    // 权限/配额问题：不写标记，下次再试
    return;
  }
  let localSites = {};
  try {
    const local = await chrome.storage.local.get([TOTP_SITES_KEY]);
    localSites = (local && local[TOTP_SITES_KEY]) || {};
  } catch (e) {
    // 读 local 失败就不要动 sync
    return;
  }

  if (Object.keys(syncSites).length > 0) {
    const merged = Object.assign({}, syncSites, localSites);
    try {
      await chrome.storage.local.set({ [TOTP_SITES_KEY]: merged });
    } catch (e) {
      // 写 local 失败：保留 sync 数据，下次重试
      return;
    }
    try {
      await chrome.storage.sync.remove([TOTP_SITES_KEY]);
    } catch (e) {
      // 清 sync 失败无妨，已迁移标记会阻止重复迁移
    }
  }
  try {
    await chrome.storage.local.set({ [TOTP_MIGRATED_KEY]: true });
  } catch (e) {
    // 标记写失败：下次会再跑一次，合并是幂等的，不会丢数据
  }
}

async function totpGetSites() {
  await migrateSitesFromSyncOnce();
  try {
    const result = await chrome.storage.local.get([TOTP_SITES_KEY]);
    return (result && result[TOTP_SITES_KEY]) || {};
  } catch (e) {
    return {};
  }
}

async function totpSaveSites(sites) {
  await chrome.storage.local.set({ [TOTP_SITES_KEY]: sites });
}

async function totpBackupSites(sites) {
  await chrome.storage.local.set({
    totpSitesBackup: {
      time: new Date().toISOString(),
      sites: sites
    }
  });
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TOTP_SITES_KEY,
    TOTP_MIGRATED_KEY,
    migrateSitesFromSyncOnce,
    totpGetSites,
    totpSaveSites,
    totpBackupSites
  };
}
