const assert = require('node:assert/strict')
const { readFileSync } = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')

function loadQueue(storage, savedIds, epoch = 1) {
  let nextId = 0
  const source = readFileSync(path.resolve(__dirname, '../src/services/captureOffline.js'), 'utf8')
    .replace(/^import .*\r?\n/gm, '')
    .replace(/^export /gm, '')
  return vm.runInNewContext(
    source +
      '\n;({ cacheOfflineSnapshot, enqueueCaptureBatch, readCaptureQueue, syncCaptureQueue })',
    {
      localStorage: {
        getItem: (key) => storage.get(key) ?? null,
        setItem: (key, value) => storage.set(key, value),
      },
      newExpenseDraft: () => ({ id: `batch-${++nextId}` }),
      validateTransactionDrafts: () => ({ errors: [] }),
      getFinancialDataEpoch: async () => epoch,
      saveExpenseBatch: async (_client, _userId, rows) => {
        for (const row of rows) {
          assert.ok(!savedIds.has(row.id), 'an entry was synced twice')
          savedIds.add(row.id)
        }
        return { saved: rows.length }
      },
    },
  )
}

test('all 102 accepted offline batches survive a reload and sync exactly once', async () => {
  const storage = new Map()
  const saved = new Set()
  const queue = loadQueue(storage, saved)
  queue.cacheOfflineSnapshot('owner', { epoch: 1, data: { categories: [] } })
  for (let i = 0; i < 102; i++) queue.enqueueCaptureBatch('owner', [{ id: `row-${i}` }], 1)
  const restarted = loadQueue(storage, saved)
  assert.equal(restarted.readCaptureQueue('owner').length, 102)
  assert.equal(restarted.readCaptureQueue('another-owner').length, 0)
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'owner' } } } }) },
  }
  assert.equal((await restarted.syncCaptureQueue(client, 'owner')).saved, 102)
  assert.equal((await restarted.syncCaptureQueue(client, 'owner')).saved, 0)
  assert.equal(saved.size, 102)
})

test('an account reset leaves old batches available for review without syncing them', async () => {
  const storage = new Map()
  const saved = new Set()
  const queue = loadQueue(storage, saved)
  queue.cacheOfflineSnapshot('owner', { epoch: 1, data: { categories: [] } })
  queue.enqueueCaptureBatch('owner', [{ id: 'old-row' }], 1)
  const restarted = loadQueue(storage, saved, 2)
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: 'owner' } } } }) },
  }
  assert.equal((await restarted.syncCaptureQueue(client, 'owner')).saved, 0)
  const batch = restarted.readCaptureQueue('owner')[0]
  assert.equal(batch.stale, true)
  assert.equal(batch.status, 'failed')
  assert.equal(saved.size, 0)
})
