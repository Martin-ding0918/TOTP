const test = require('node:test');
const assert = require('node:assert');

function makeChrome({ local = {}, sync = {}, failLocalSet = false } = {}) {
  const state = { local: { ...local }, sync: { ...sync } };
  const clone = (v) => JSON.parse(JSON.stringify(v));
  return {
    state,
    api: {
      storage: {
        local: {
          async get(keys) {
            const out = {};
            for (const k of keys) if (k in state.local) out[k] = clone(state.local[k]);
            return out;
          },
          async set(obj) {
            if (failLocalSet) throw new Error('quota');
            Object.assign(state.local, clone(obj));
          }
        },
        sync: {
          async get(keys) {
            const out = {};
            for (const k of keys) if (k in state.sync) out[k] = clone(state.sync[k]);
            return out;
          },
          async remove(keys) {
            for (const k of keys) delete state.sync[k];
          }
        }
      }
    }
  };
}

async function freshModule(api) {
  globalThis.chrome = api;
  delete require.cache[require.resolve('../storage.js')];
  return require('../storage.js');
}

test('migrates sync to local once and clears sync', async () => {
  const mock = makeChrome({ sync: { totpSites: { A: { secret: 'AAA' } } } });
  const mod = await freshModule(mock.api);
  await mod.migrateSitesFromSyncOnce();
  assert.deepEqual(mock.state.local.totpSites, { A: { secret: 'AAA' } });
  assert.equal(mock.state.sync.totpSites, undefined);
  assert.equal(mock.state.local.totpMigratedFromSync, true);

  // 再跑一次不会覆盖后来新增的数据
  await mock.api.storage.local.set({ totpSites: { A: { secret: 'AAA' }, B: { secret: 'BBB' } } });
  await mod.migrateSitesFromSyncOnce();
  assert.equal(Object.keys(mock.state.local.totpSites).length, 2);
});

test('merges when both local and sync have data; local wins on conflicts', async () => {
  const mock = makeChrome({
    local: { totpSites: { B: { secret: 'LOCAL' } } },
    sync: { totpSites: { A: { secret: 'SYNC' }, B: { secret: 'SYNC-OLD' } } }
  });
  const mod = await freshModule(mock.api);
  await mod.migrateSitesFromSyncOnce();
  assert.deepEqual(mock.state.local.totpSites, {
    A: { secret: 'SYNC' },
    B: { secret: 'LOCAL' }
  });
  assert.equal(mock.state.sync.totpSites, undefined);
});

test('local write failure keeps sync data intact (no data loss)', async () => {
  const mock = makeChrome({ sync: { totpSites: { A: { secret: 'AAA' } } }, failLocalSet: true });
  const mod = await freshModule(mock.api);
  await mod.migrateSitesFromSyncOnce();
  assert.deepEqual(mock.state.sync.totpSites, { A: { secret: 'AAA' } });
  assert.equal(mock.state.local.totpMigratedFromSync, undefined);
});

test('getSites reads local and triggers migration', async () => {
  const mock = makeChrome({ sync: { totpSites: { A: { secret: 'AAA' } } } });
  const mod = await freshModule(mock.api);
  const sites = await mod.totpGetSites();
  assert.deepEqual(sites, { A: { secret: 'AAA' } });
  assert.equal(mock.state.sync.totpSites, undefined);
});

test('saveSites writes local only and backupSites snapshots', async () => {
  const mock = makeChrome({});
  const mod = await freshModule(mock.api);
  await mod.totpSaveSites({ X: { secret: 'XXX' } });
  assert.deepEqual(mock.state.local.totpSites, { X: { secret: 'XXX' } });
  assert.equal(mock.state.sync.totpSites, undefined);
  await mod.totpBackupSites({ X: { secret: 'XXX' } });
  assert.deepEqual(mock.state.local.totpSitesBackup.sites, { X: { secret: 'XXX' } });
  assert.ok(mock.state.local.totpSitesBackup.time);
});
