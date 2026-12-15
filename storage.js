// 统一存储：站点数据只存 chrome.storage.local。
// background 是唯一的读写方：所有存储操作经同一队列串行执行，其它上下文通过消息访问。
// 迁移只把旧版 storage.sync 合并进 local 并打本地标记，**绝不自动删除 sync**（多设备升级不会丢数据）。
const TOTP_SITES_KEY = 'totpSites';
const TOTP_MIGRATED_KEY = 'totpMigratedFromSync';
const TOTP_BACKUP_KEY = 'totpSitesBackup';
const TOTP_SYNC_CLEANED_KEY = 'totpSyncCleanedAt';
const TOTP_STORAGE_MESSAGE = 'TOTP_STORAGE';

function storageError(code) {
  return new Error(code);
}

function isPlainObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

// 只在 background 中调用。返回一组共享同一串行队列的操作。
function createStorageService(storage) {
  let tail = Promise.resolve();

  function enqueue(task) {
    const run = tail.then(task, task);
    tail = run.then(() => {}, () => {});
    return run;
  }

  // 必须在队列内调用。失败时不写标记、不改 local 数据，下次重试；sync 永远保留。
  async function migrateInternal() {
    let localState;
    try {
      localState = await storage.local.get([TOTP_MIGRATED_KEY, TOTP_SITES_KEY]);
    } catch (e) {
      // 读不到本地状态就无法安全合并，直接跳过本次迁移（不动任何数据）
      return false;
    }
    if (localState && localState[TOTP_MIGRATED_KEY]) return true;

    let syncState;
    try {
      syncState = await storage.sync.get([TOTP_SITES_KEY]);
    } catch (e) {
      // sync 读失败：不写标记，下次重试
      return false;
    }

    const localSites = localState && isPlainObject(localState[TOTP_SITES_KEY])
      ? localState[TOTP_SITES_KEY]
      : {};
    const syncSites = syncState && isPlainObject(syncState[TOTP_SITES_KEY])
      ? syncState[TOTP_SITES_KEY]
      : {};

    if (Object.keys(syncSites).length > 0) {
      // local 优先：迁移前用户已经在 local 写过的数据不会被旧 sync 覆盖
      const merged = Object.assign({}, syncSites, localSites);
      try {
        // 数据与标记一次写入；写失败则两者都不落，sync 保留，下次重试
        await storage.local.set({ [TOTP_SITES_KEY]: merged, [TOTP_MIGRATED_KEY]: true });
      } catch (e) {
        return false;
      }
    } else {
      try {
        await storage.local.set({ [TOTP_MIGRATED_KEY]: true });
      } catch (e) {
        return false;
      }
    }
    return true;
  }

  async function readSitesOrThrow() {
    let result;
    try {
      result = await storage.local.get([TOTP_SITES_KEY]);
    } catch (e) {
      throw storageError('storage_read_failed');
    }
    const sites = result && result[TOTP_SITES_KEY];
    if (sites === undefined) return {};
    if (!isPlainObject(sites)) throw storageError('storage_corrupt');
    return sites;
  }

  async function assertLocalReadable() {
    try {
      await storage.local.get([TOTP_SITES_KEY]);
    } catch (e) {
      throw storageError('storage_read_failed');
    }
  }

  return {
    migrate() {
      return enqueue(() => migrateInternal());
    },

    getSites() {
      return enqueue(async () => {
        await migrateInternal();
        return readSitesOrThrow();
      });
    },

    saveSites(sites) {
      return enqueue(async () => {
        if (!isPlainObject(sites)) throw storageError('invalid_sites');
        await migrateInternal();
        // 写之前确认本地存储可读；读失败就拒绝写入，避免用空配置覆盖旧数据
        await assertLocalReadable();
        try {
          await storage.local.set({ [TOTP_SITES_KEY]: sites });
        } catch (e) {
          throw storageError('storage_write_failed');
        }
        return true;
      });
    },

    backupSites(sites) {
      return enqueue(async () => {
        if (!isPlainObject(sites)) throw storageError('invalid_sites');
        try {
          await storage.local.set({
            [TOTP_BACKUP_KEY]: {
              time: new Date().toISOString(),
              sites: sites
            }
          });
        } catch (e) {
          throw storageError('storage_write_failed');
        }
        return true;
      });
    },

    restoreBackup() {
      return enqueue(async () => {
        let result;
        try {
          result = await storage.local.get([TOTP_BACKUP_KEY]);
        } catch (e) {
          throw storageError('storage_read_failed');
        }
        const backup = result && result[TOTP_BACKUP_KEY];
        if (!backup || !isPlainObject(backup.sites)) throw storageError('no_backup');
        await assertLocalReadable();
        try {
          await storage.local.set({ [TOTP_SITES_KEY]: backup.sites });
        } catch (e) {
          throw storageError('storage_write_failed');
        }
        return true;
      });
    },

    // 用户显式操作：清空共享 sync 里的旧密钥。迁移从不调用它。
    cleanupSync() {
      return enqueue(async () => {
        try {
          await storage.sync.remove([TOTP_SITES_KEY]);
        } catch (e) {
          throw storageError('sync_cleanup_failed');
        }
        try {
          await storage.local.set({ [TOTP_SYNC_CLEANED_KEY]: new Date().toISOString() });
        } catch (e) {
          // 清理已完成；时间戳写失败不影响结果
        }
        return true;
      });
    },

    status() {
      return enqueue(async () => {
        await migrateInternal();
        let localState;
        try {
          localState = await storage.local.get([
            TOTP_SITES_KEY, TOTP_MIGRATED_KEY, TOTP_BACKUP_KEY, TOTP_SYNC_CLEANED_KEY
          ]);
        } catch (e) {
          throw storageError('storage_read_failed');
        }
        const sites = localState && localState[TOTP_SITES_KEY];
        const backup = localState && localState[TOTP_BACKUP_KEY];
        let syncSiteCount = null;
        try {
          const syncState = await storage.sync.get([TOTP_SITES_KEY]);
          const syncSites = syncState && syncState[TOTP_SITES_KEY];
          syncSiteCount = isPlainObject(syncSites) ? Object.keys(syncSites).length : 0;
        } catch (e) {
          syncSiteCount = null;
        }
        return {
          siteCount: isPlainObject(sites) ? Object.keys(sites).length : 0,
          migrated: !!(localState && localState[TOTP_MIGRATED_KEY]),
          hasBackup: !!(backup && isPlainObject(backup.sites)),
          backupTime: (backup && typeof backup.time === 'string' && backup.time) || null,
          backupCount: (backup && isPlainObject(backup.sites)) ? Object.keys(backup.sites).length : 0,
          syncSiteCount: syncSiteCount,
          syncCleanedAt: (localState && localState[TOTP_SYNC_CLEANED_KEY]) || null
        };
      });
    }
  };
}

async function handleStorageRequest(service, request) {
  const payload = (request && request.payload) || {};
  switch (request && request.op) {
    case 'get': return service.getSites();
    case 'save': return service.saveSites(payload.sites);
    case 'backup': return service.backupSites(payload.sites);
    case 'restoreBackup': return service.restoreBackup();
    case 'cleanupSync': return service.cleanupSync();
    case 'status': return service.status();
    default: throw storageError('unknown_operation');
  }
}

function createStorageMessageHandler(service) {
  return function handler(request, sender, sendResponse) {
    if (!request || request.type !== TOTP_STORAGE_MESSAGE) return false;
    handleStorageRequest(service, request).then(
      (result) => sendResponse({ ok: true, result: result }),
      () => sendResponse({ ok: false, error: 'storage_operation_failed' })
    );
    return true;
  };
}

function initializeStorageBackground(chromeApi) {
  const api = chromeApi || chrome;
  const service = createStorageService(api.storage);
  api.runtime.onMessage.addListener(createStorageMessageHandler(service));
  return service;
}

// 客户端（content / popup / options）通过消息访问 background，不自带存储写入能力。
function storageRequest(op, payload) {
  return new Promise((resolve, reject) => {
    if (typeof chrome === 'undefined' || !chrome.runtime ||
        typeof chrome.runtime.sendMessage !== 'function') {
      reject(storageError('storage_unavailable'));
      return;
    }
    try {
      chrome.runtime.sendMessage(
        { type: TOTP_STORAGE_MESSAGE, op: op, payload: payload || {} },
        (response) => {
          if (chrome.runtime.lastError) {
            reject(storageError('storage_unavailable'));
            return;
          }
          if (!response || response.ok !== true) {
            reject(storageError('storage_operation_failed'));
            return;
          }
          resolve(response.result);
        }
      );
    } catch (e) {
      reject(storageError('storage_unavailable'));
    }
  });
}

async function totpGetSites() {
  return storageRequest('get');
}

async function totpSaveSites(sites) {
  return storageRequest('save', { sites: sites });
}

async function totpBackupSites(sites) {
  return storageRequest('backup', { sites: sites });
}

async function totpGetStorageStatus() {
  return storageRequest('status');
}

async function totpRestoreBackup() {
  return storageRequest('restoreBackup');
}

async function totpClearSyncSites() {
  return storageRequest('cleanupSync');
}

if (typeof self !== 'undefined' && self.TOTP_BACKGROUND_CONTEXT === true &&
    typeof chrome !== 'undefined' && chrome.runtime && chrome.runtime.onMessage) {
  self.TOTP_STORAGE_SERVICE = initializeStorageBackground(chrome);
}

if (typeof module !== 'undefined' && module.exports) {
  module.exports = {
    TOTP_SITES_KEY,
    TOTP_MIGRATED_KEY,
    TOTP_BACKUP_KEY,
    TOTP_SYNC_CLEANED_KEY,
    TOTP_STORAGE_MESSAGE,
    createStorageService,
    createStorageMessageHandler,
    handleStorageRequest,
    initializeStorageBackground,
    storageRequest,
    totpGetSites,
    totpSaveSites,
    totpBackupSites,
    totpGetStorageStatus,
    totpRestoreBackup,
    totpClearSyncSites
  };
}
