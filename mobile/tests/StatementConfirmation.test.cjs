const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')
const file = path.resolve(__dirname, '../src/features/statements/StatementImports.js')
const source = fs.readFileSync(file, 'utf8')
const babel = createRequire(path.resolve(__dirname, '../package.json'))('@babel/core')
const ast = babel.parseSync(source, {
  configFile: false,
  babelrc: false,
  sourceType: 'module',
  parserOpts: { plugins: ['jsx'] },
})
let callback
function visit(node) {
  if (!node || typeof node !== 'object') return
  if (
    node.type === 'ArrowFunctionExpression' &&
    node.async &&
    source.slice(node.start, node.end).includes('const result = await saveStatement')
  )
    callback = node
  for (const value of Object.values(node))
    if (Array.isArray(value)) value.forEach(visit)
    else if (value && typeof value === 'object') visit(value)
}
visit(ast)
assert.ok(callback)
function harness(overrides = {}) {
  const state = { saves: 0, confirming: false, refreshed: false, rows: ['preview'], success: null }
  const context = {
    importBlocked: false,
    problem: '',
    confirming: false,
    plan: { balanceMismatch: true },
    acceptDifference: false,
    setConfirming: (v) => {
      state.confirming = v
    },
    supabase: {},
    account: 'wallet',
    data: { epoch: 0, currency: 'GHS', categories: [] },
    rows: ['preview'],
    userId: 'owner',
    live: { current: true },
    saveStatement: async () => {
      state.saves++
      return { saved: 1, skipped: 0 }
    },
    setSuccess: (value) => {
      state.success = value
    },
    setRows: (v) => {
      state.rows = v
    },
    loadStatementData: async () => ({}),
    setData: () => {},
    setMessage: () => {},
    onSaved: async () => {
      state.refreshed = true
    },
    ...overrides,
  }
  return {
    state,
    run: vm.runInNewContext(`(${source.slice(callback.start, callback.end)})`, context),
  }
}
test('native import requests confirmation before writing and blocks unacknowledged mismatch', async () => {
  const first = harness()
  await first.run()
  assert.equal(first.state.confirming, true)
  assert.equal(first.state.saves, 0)
  const blocked = harness({ confirming: true })
  await assert.rejects(blocked.run(), /balance difference/)
  assert.equal(blocked.state.saves, 0)
})
test('native import blocks conflicting or invalid rows even if its handler is invoked', async () => {
  const h = harness({ importBlocked: true, confirming: true, acceptDifference: true })
  await assert.rejects(h.run(), /duplicates and reference conflicts/)
  assert.equal(h.state.saves, 0)
})
test('native confirmed import refreshes only after successful save', async () => {
  const h = harness({ confirming: true, acceptDifference: true })
  await h.run()
  assert.equal(h.state.saves, 1)
  assert.equal(h.state.success.saved, 1)
  assert.equal(h.state.refreshed, true)
  assert.equal(h.state.rows.length, 0)
})
test('native failed import retains preview and does not refresh as successful', async () => {
  const h = harness({
    confirming: true,
    acceptDifference: true,
    saveStatement: async () => {
      throw Error('Network unavailable')
    },
  })
  await assert.rejects(h.run(), /Network unavailable/)
  assert.deepEqual(h.state.rows, ['preview'])
  assert.equal(h.state.success, null)
  assert.equal(h.state.refreshed, false)
})

test('native success stays absent until the save response is confirmed', async () => {
  let resolve
  const pending = new Promise((done) => {
    resolve = done
  })
  const h = harness({ confirming: true, acceptDifference: true, saveStatement: () => pending })
  const run = h.run()
  assert.equal(h.state.success, null)
  resolve({ saved: 39, skipped: 24 })
  await run
  assert.equal(h.state.success.saved, 39)
  assert.equal(h.state.success.skipped, 24)
})
test('a refresh failure does not erase confirmed save success or restore an already saved preview', async () => {
  const h = harness({
    confirming: true,
    acceptDifference: true,
    loadStatementData: async () => {
      throw Error('Refresh unavailable')
    },
  })
  await assert.rejects(h.run(), /Refresh unavailable/)
  assert.equal(h.state.success.saved, 1)
  assert.equal(h.state.rows.length, 0)
})
