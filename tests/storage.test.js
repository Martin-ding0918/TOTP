const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');

const STORAGE_PATH = require.resolve('../storage.js');

function clone(v) {
  return JSON.parse(JSON.stringify(v));
}

function makeStorage(initial = {}) {
  const state = {
    local: clone(initial.local || {}),
    sync: clone(initial.sync || {})
  };
  const calls = { localGet: 0, localSet: 0, syncGet: 0, syncRemove: 0, localSetKeys: [] };
  const fail = { localGet: false, localSet: false, syncGet: false, syncRemove: false };
  const hooks = { beforeLocalGet: null, beforeLocalSet: null, beforeSyncGet: null, beforeSyncRemove: null };

  function pick(source, keys) {
    const out = {};
    for (const k of keys) if (k in source) out[k] = clone(source[k]);
    return out;
  }

  const storage = {
    local: {
      async get(keys) {
        calls.localGet++;
        if (hooks.beforeLocalGet) await hooks.beforeLocalGet(keys, state);
        if (fail.localGet) throw new Error('read failed');
        return pick(state.local, keys);
      },
      async set(obj) {
        calls.localSet++;
        calls.localSetKeys.push(Object.keys(obj));
        if (hooks.beforeLocalSet) await hooks.beforeLocalSet(obj, state);
        if (fail.localSet) throw new Error('write failed');
        Object.assign(state.local, clone(obj));
      }
    },
    sync: {
      async get(keys) {
        calls.syncGet++;
        if (hooks.beforeSyncGet) await hooks.beforeSyncGet(keys, state);
        if (fail.syncGet) throw new Error('read failed');
        return pick(state.sync, keys);
      },
      async remove(keys) {
        calls.syncRemove++;
        if (hooks.beforeSyncRemove) await hooks.beforeSyncRemove(keys, state);
        if (fail.syncRemove) throw new Error('remove failed');
        for (const k of keys) delete state.sync[k];
      }
    }
  };
  return { storage, state, calls, fail, hooks };
}

function freshStorage(chromeGlobal) {
  if (chromeGlobal === undefined) delete globalThis.chrome;
  else globalThis.chrome = chromeGlobal;
  delete require.cache[STORAGE_PATH];
  return require(STORAGE_PATH);
}

const sitesA = { A: { secret: 'AAA', domains: ['a.com'] } };
const sitesB = { B: { secret: 'BBB', domains: ['b.com'] } };

test('migration merges sync into local, marks migrated, and does NOT delete sync', async () => {
  const mock = makeStorage({ sync: { totpSites: sitesA } });
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await service.migrate();

  assert.deepEqual(mock.state.local.totpSites, sitesA);
  assert.equal(mock.state.local.totpMigratedFromSync, true);
  // 阻塞 3：共享 sync 数据必须保留，其它未升级设备还能读到
  assert.deepEqual(mock.state.sync.totpSites, sitesA);
  assert.equal(mock.calls.syncRemove, 0);
});

test('second profile can still migrate after first profile finished', async () => {
  const sharedSync = { totpSites: sitesA };
  const profile1 = makeStorage({ sync: sharedSync });
  const profile2 = makeStorage({ sync: sharedSync });
  const { createStorageService } = freshStorage();

  const service1 = createStorageService(profile1.storage);
  await service1.migrate();
  assert.deepEqual(profile1.state.local.totpSites, sitesA);
  assert.deepEqual(profile2.state.sync.totpSites, sitesA);

  const service2 = createStorageService(profile2.storage);
  const sites = await service2.getSites();
  assert.deepEqual(sites, sitesA);
  assert.equal(profile2.state.local.totpMigratedFromSync, true);
});

test('two concurrent migrations only write the site data once', async () => {
  const mock = makeStorage({ sync: { totpSites: sitesA } });
  mock.hooks.beforeLocalGet = async () => {
    await new Promise((resolve) => setTimeout(resolve, 10));
  };
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await Promise.all([service.migrate(), service.migrate(), service.getSites()]);

  assert.deepEqual(mock.state.local.totpSites, sitesA);
  assert.equal(mock.calls.localSet, 1);
  assert.deepEqual(mock.calls.localSetKeys[0].sort(), ['totpMigratedFromSync', 'totpSites']);
});

test('concurrent newer local save survives an in-flight migration', async () => {
  const mock = makeStorage({ sync: { totpSites: sitesA } });
  mock.hooks.beforeSyncGet = async () => {
    await new Promise((resolve) => setTimeout(resolve, 20));
  };
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  const migrating = service.migrate();
  // 用户在迁移进行中读取并保存了更新的数据（经由同一个 service 队列）
  const current = await service.getSites();
  assert.deepEqual(current, sitesA);
  current.C = { secret: 'CCC', domains: ['c.com'] };
  const saving = service.saveSites(current);
  await Promise.all([migrating, saving]);

  assert.deepEqual(mock.state.local.totpSites, {
    A: { secret: 'AAA', domains: ['a.com'] },
    C: { secret: 'CCC', domains: ['c.com'] }
  });
  assert.equal(mock.state.local.totpMigratedFromSync, true);
});

test('migration failure writing local keeps sync and leaves marker unset', async () => {
  const mock = makeStorage({ sync: { totpSites: sitesA } });
  mock.fail.localSet = true;
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await service.migrate();

  assert.deepEqual(mock.state.sync.totpSites, sitesA);
  assert.equal(mock.state.local.totpMigratedFromSync, undefined);
  assert.equal(mock.state.local.totpSites, undefined);

  mock.fail.localSet = false;
  await service.migrate();
  assert.deepEqual(mock.state.local.totpSites, sitesA);
  assert.equal(mock.state.local.totpMigratedFromSync, true);
});

test('sync read failure during migration leaves marker unset and retries later', async () => {
  const mock = makeStorage({
    local: { totpSites: { L: { secret: 'LOCAL' } } },
    sync: { totpSites: sitesA }
  });
  mock.fail.syncGet = true;
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await service.migrate();
  assert.equal(mock.state.local.totpMigratedFromSync, undefined);
  assert.deepEqual(mock.state.local.totpSites, { L: { secret: 'LOCAL' } });

  const sitesWhileFailing = await service.getSites();
  assert.deepEqual(sitesWhileFailing, { L: { secret: 'LOCAL' } });

  mock.fail.syncGet = false;
  const sites = await service.getSites();
  assert.deepEqual(sites, {
    A: { secret: 'AAA', domains: ['a.com'] },
    L: { secret: 'LOCAL' }
  });
  assert.equal(mock.state.local.totpMigratedFromSync, true);
});

test('local read failure throws and blocks subsequent saves (no empty overwrite)', async () => {
  const mock = makeStorage({ local: { totpSites: sitesA } });
  mock.fail.localGet = true;
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await assert.rejects(() => service.getSites(), /storage_read_failed/);
  await assert.rejects(() => service.saveSites(sitesB), /storage_read_failed/);
  assert.deepEqual(mock.state.local.totpSites, sitesA);
  assert.equal(mock.calls.localSet, 0);
});

test('explicit sync cleanup fails cleanly, keeps data, and can be retried', async () => {
  const mock = makeStorage({ sync: { totpSites: sitesA } });
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);
  await service.migrate();

  mock.fail.syncRemove = true;
  await assert.rejects(() => service.cleanupSync(), /sync_cleanup_failed/);
  assert.deepEqual(mock.state.sync.totpSites, sitesA);
  assert.equal(mock.state.local.totpMigratedFromSync, true);

  mock.fail.syncRemove = false;
  await service.cleanupSync();
  assert.equal(mock.state.sync.totpSites, undefined);
  assert.ok(mock.state.local.totpSyncCleanedAt);
});

test('save writes local only, never sync', async () => {
  const mock = makeStorage({});
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await service.saveSites(sitesB);

  assert.deepEqual(mock.state.local.totpSites, sitesB);
  assert.equal(mock.state.sync.totpSites, undefined);
  assert.equal(mock.calls.syncRemove, 0);
});

test('backup, restore, and status report backup metadata', async () => {
  const mock = makeStorage({ local: { totpSites: sitesA } });
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  await service.backupSites(sitesA);
  let status = await service.status();
  assert.equal(status.hasBackup, true);
  assert.equal(status.backupCount, 1);
  assert.ok(status.backupTime);

  await service.saveSites(sitesB);
  await service.restoreBackup();
  assert.deepEqual(mock.state.local.totpSites, sitesA);

  const empty = makeStorage({});
  const emptyService = createStorageService(empty.storage);
  await assert.rejects(() => emptyService.restoreBackup(), /no_backup/);
});

test('status reports sync count without deleting sync', async () => {
  const mock = makeStorage({ local: { totpSites: sitesA }, sync: { totpSites: sitesB } });
  const { createStorageService } = freshStorage();
  const service = createStorageService(mock.storage);

  const status = await service.status();
  // 迁移后 local 里是 local + sync 的合并结果
  assert.equal(status.siteCount, 2);
  assert.equal(status.migrated, true);
  assert.equal(status.syncSiteCount, 1);
  assert.deepEqual(mock.state.sync.totpSites, sitesB);
});

test('message handler serves storage ops and returns fixed errors', async () => {
  const mock = makeStorage({ local: { totpSites: sitesA } });
  const { createStorageService, createStorageMessageHandler, TOTP_STORAGE_MESSAGE } = freshStorage();
  const service = createStorageService(mock.storage);
  const handler = createStorageMessageHandler(service);

  function send(request) {
    return new Promise((resolve) => {
      const ret = handler(request, {}, resolve);
      assert.equal(ret, true);
    });
  }

  const got = await send({ type: TOTP_STORAGE_MESSAGE, op: 'get' });
  assert.equal(got.ok, true);
  assert.deepEqual(got.result, sitesA);

  const saved = await send({ type: TOTP_STORAGE_MESSAGE, op: 'save', payload: { sites: sitesB } });
  assert.equal(saved.ok, true);
  assert.deepEqual(mock.state.local.totpSites, sitesB);

  const bad = await send({ type: TOTP_STORAGE_MESSAGE, op: 'save', payload: { sites: null } });
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'storage_operation_failed');
  assert.equal(JSON.stringify(bad).includes('secret'), false);
});

test('non-storage messages are ignored (background leaves other listeners alone)', async () => {
  const mock = makeStorage({});
  const { createStorageService, createStorageMessageHandler } = freshStorage();
  const handler = createStorageMessageHandler(createStorageService(mock.storage));
  let called = false;
  const ret = handler({ type: 'SOMETHING_ELSE' }, {}, () => { called = true; });
  assert.equal(ret, false);
  assert.equal(called, false);
});

test('client wrappers go through runtime messaging', async () => {
  const requests = [];
  globalThis.chrome = {
    runtime: {
      lastError: null,
      sendMessage(request, callback) {
        requests.push(request);
        callback({ ok: true, result: sitesA });
      }
    }
  };
  const mod = freshStorage(globalThis.chrome);

  const sites = await mod.totpGetSites();
  assert.deepEqual(sites, sitesA);
  await mod.totpSaveSites(sitesA);
  await mod.totpBackupSites(sitesA);
  await mod.totpGetStorageStatus();
  await mod.totpRestoreBackup();
  await mod.totpClearSyncSites();
  delete globalThis.chrome;

  assert.deepEqual(requests.map((r) => r.op), ['get', 'save', 'backup', 'status', 'restoreBackup', 'cleanupSync']);
  assert.ok(requests.every((r) => r.type === 'TOTP_STORAGE'));
  assert.deepEqual(requests[1].payload, { sites: sitesA });
  assert.equal(requests[1].op, 'save');
});

test('client wrapper rejects with fixed errors on failure', async () => {
  const mod = freshStorage({
    runtime: {
      lastError: null,
      sendMessage(request, callback) {
        callback({ ok: false, error: 'storage_operation_failed' });
      }
    }
  });
  await assert.rejects(() => mod.totpGetSites(), /storage_operation_failed/);
  delete globalThis.chrome;
});

test('client wrapper rejects when extension messaging is unavailable', async () => {
  const mod = freshStorage({});
  await assert.rejects(() => mod.totpGetSites(), /storage_unavailable/);
  delete globalThis.chrome;
});
