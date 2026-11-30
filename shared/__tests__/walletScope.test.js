import test from 'node:test'
import assert from 'node:assert/strict'
import { loadMoneyData } from '../moneyService.js'

function clientFor(userId = 'owner') {
  return {
    auth: { getUser: async () => ({ data: { user: { id: userId } } }) },
    rpc: async (name) => {
      assert.equal(name, 'get_wallet_balances', 'retired planning RPC must not be needed')
      return { data: [{ id: 'wallet', balance: '150.00' }] }
    },
    from(table) {
      assert.equal(table, 'profiles', 'retired planning tables must not be queried')
      return {
        select() {
          return this
        },
        eq(key, value) {
          assert.equal(key, 'id')
          assert.equal(value, 'owner')
          return this
        },
        single: async () => ({ data: { financial_data_epoch: 3 } }),
      }
    },
  }
}

test('wallets remain available without debt or payday services in the simplified clients', async () => {
  const result = await loadMoneyData(clientFor(), 'owner', { includePlanning: false })
  assert.deepEqual(result.wallets, [{ id: 'wallet', balance: '150.00' }])
  assert.equal(result.epoch, 3)
  assert.deepEqual(result.debts, [])
  assert.deepEqual(result.plans, [])
})

test('simplified wallet loading still refuses an account mismatch before reading records', async () => {
  await assert.rejects(
    loadMoneyData(clientFor('other'), 'owner', { includePlanning: false }),
    /session expired/,
  )
})
