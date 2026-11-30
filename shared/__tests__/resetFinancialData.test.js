import assert from 'node:assert/strict'
import test from 'node:test'
import { resetFinancialData } from '../resetFinancialData.js'
import { createResetHandler } from '../../supabase/functions/reset-financial-data/handler.js'

const user = { id: 'account-a', email: 'account-a@example.test' }
function serverFixture(options = {}) {
  const calls = []
  const auth = {
    async getUser(token) {
      calls.push(['identity', token])
      return options.identity || { data: { user }, error: null }
    },
    async signInWithPassword(credentials) {
      calls.push(['password', { ...credentials }])
      return (
        options.verification || {
          data: { user, session: { access_token: 'temporary-token' } },
          error: null,
        }
      )
    },
    async signOut(scope) {
      calls.push(['signOut', scope])
      if (options.cleanupFails) throw new Error('cleanup failed')
    },
  }
  const handler = createResetHandler({
    env: (name) =>
      ({
        SUPABASE_URL: 'https://example.test',
        SUPABASE_PUBLISHABLE_KEYS: '{"default":"public"}',
        SUPABASE_SECRET_KEYS: '{"default":"secret"}',
      })[name],
    createClient(_url, key, config) {
      calls.push(['client', key, config.auth.persistSession])
      return key === 'secret'
        ? {
            async rpc(name, args) {
              calls.push(['reset', name, args])
              return { error: options.resetError || null }
            },
          }
        : { auth }
    },
  })
  return { calls, handler }
}
function request(
  body = { password: ' current password ', confirmation: 'RESET_MY_DATA' },
  token = 'app-token',
) {
  return new Request('https://example.test/reset-financial-data', {
    method: 'POST',
    headers: token ? { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(body),
  })
}

test('reset uses verified identity, preserves password whitespace, and revokes only the temporary session', async () => {
  const { handler, calls } = serverFixture()
  const response = await handler(
    request({
      password: ' current password ',
      confirmation: 'RESET_MY_DATA',
      userId: 'victim',
      email: 'victim@example.test',
    }),
  )
  assert.equal(response.status, 200)
  assert.deepEqual(await response.json(), { ok: true })
  assert.deepEqual(
    calls.find(([kind]) => kind === 'password'),
    ['password', { email: user.email, password: ' current password ' }],
  )
  assert.deepEqual(
    calls.find(([kind]) => kind === 'reset'),
    ['reset', 'reset_spendwise_data', { p_user_id: user.id }],
  )
  assert.deepEqual(calls.at(-1), ['signOut', { scope: 'local' }])
  assert.ok(calls.filter(([kind]) => kind === 'client').every((call) => call[2] === false))
  assert.equal(response.headers.get('cache-control'), 'no-store')
})

for (const [label, body] of [
  ['no password', { confirmation: 'RESET_MY_DATA' }],
  ['empty password', { password: '', confirmation: 'RESET_MY_DATA' }],
  ['no confirmation', { password: 'password' }],
  ['oversized password', { password: 'a'.repeat(1025), confirmation: 'RESET_MY_DATA' }],
  ['null body', null],
]) {
  test(`rejects ${label} before contacting Auth or the database`, async () => {
    const { handler, calls } = serverFixture()
    assert.equal((await handler(request(body))).status, 400)
    assert.deepEqual(calls, [])
  })
}

test('requires a bearer token and rejects invalid sessions before checking passwords', async () => {
  const { handler, calls } = serverFixture({
    identity: { data: { user: null }, error: { message: 'expired' } },
  })
  assert.equal((await handler(request(undefined, ''))).status, 401)
  assert.deepEqual(calls, [])
  assert.equal((await handler(request())).status, 401)
  assert.ok(!calls.some(([kind]) => kind === 'password' || kind === 'reset'))
})

for (const [label, verification, status] of [
  ['incorrect password', { data: { user: null }, error: { status: 400 } }, 403],
  ['rate limit', { data: null, error: { status: 429 } }, 429],
  ['another account', { data: { user: { id: 'account-b' }, session: {} } }, 403],
  ['missing verification session', { data: { user } }, 403],
]) {
  test(`${label} cannot call the reset operation`, async () => {
    const { handler, calls } = serverFixture({ verification })
    assert.equal((await handler(request())).status, status)
    assert.ok(
      !calls.some(([kind, key]) => kind === 'reset' || (kind === 'client' && key === 'secret')),
    )
  })
}

test('failed database operation reports failure without exposing internal details', async () => {
  const { handler, calls } = serverFixture({ resetError: { message: 'private database detail' } })
  const response = await handler(request())
  assert.equal(response.status, 500)
  assert.ok(!(await response.text()).includes('private database detail'))
  assert.equal(calls.at(-1)[0], 'signOut')
})

test('temporary session cleanup failure does not turn a completed reset into a retry', async () => {
  const { handler } = serverFixture({ cleanupFails: true })
  assert.equal((await handler(request())).status, 200)
})

test('preflight works, GET and malformed JSON cannot trigger a reset', async () => {
  const { handler, calls } = serverFixture()
  assert.equal(
    (await handler(new Request('https://example.test', { method: 'OPTIONS' }))).status,
    200,
  )
  assert.equal((await handler(new Request('https://example.test'))).status, 405)
  assert.equal(
    (
      await handler(
        new Request('https://example.test', {
          method: 'POST',
          headers: { Authorization: 'Bearer token' },
          body: '{broken',
        }),
      )
    ).status,
    400,
  )
  assert.deepEqual(calls, [])
})

function clientFixture({ accountId = user.id, result = { data: { ok: true } } } = {}) {
  const calls = []
  return {
    calls,
    client: {
      auth: {
        getSession: async () => ({
          data: { session: { user: { id: accountId }, access_token: 'app-token' } },
        }),
      },
      functions: {
        invoke: async (...args) => {
          calls.push(args)
          return result
        },
      },
    },
  }
}
const validInput = { userId: user.id, password: 'current password', confirmed: true }

test('client sends password confirmation to the endpoint with its current access token', async () => {
  const { client, calls } = clientFixture()
  await resetFinancialData(client, validInput)
  assert.deepEqual(calls, [
    [
      'reset-financial-data',
      {
        headers: { Authorization: 'Bearer app-token' },
        body: { password: validInput.password, confirmation: 'RESET_MY_DATA' },
      },
    ],
  ])
})

test('client blocks empty passwords, unchecked confirmation, and account switches', async () => {
  const { client, calls } = clientFixture({ accountId: 'another-account' })
  await assert.rejects(
    resetFinancialData(client, { ...validInput, password: '' }),
    /current password/,
  )
  await assert.rejects(resetFinancialData(client, { ...validInput, confirmed: false }), /Confirm/)
  await assert.rejects(resetFinancialData(client, validInput), /account changed/)
  assert.deepEqual(calls, [])
})

test('client never treats a malformed response or an incorrect password as success', async () => {
  const failed = clientFixture({ result: { error: { context: { status: 403 } } } })
  await assert.rejects(resetFinancialData(failed.client, validInput), /current password/)
  const malformed = clientFixture({ result: { data: { message: 'ok' } } })
  await assert.rejects(resetFinancialData(malformed.client, validInput), /Could not confirm/)
})

test('client distinguishes a missing backend from password and network errors', async () => {
  const missing = clientFixture({ result: { error: { context: { status: 404 } } } })
  await assert.rejects(resetFinancialData(missing.client, validInput), /has not been enabled/)
  const unreachable = clientFixture({ result: { error: { name: 'FunctionsFetchError' } } })
  await assert.rejects(resetFinancialData(unreachable.client, validInput), /Could not reach/)
})
