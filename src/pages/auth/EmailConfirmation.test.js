import { test } from 'node:test'
import assert from 'node:assert/strict'
import { confirmEmailLink } from '../../lib/emailConfirmation.js'

test('verifies token-hash confirmation once when the callback mounts twice', async () => {
  let calls = 0
  const session = { user: { id: 'confirmed-user' } }
  const client = {
    auth: {
      verifyOtp: async (params) => {
        calls++
        assert.deepEqual(params, { token_hash: 'one-time-token', type: 'email' })
        return { data: { session }, error: null }
      },
    },
  }
  const href = 'https://spendwise.example/auth/callback?token_hash=one-time-token&type=email'
  const results = await Promise.all([
    confirmEmailLink(client, href),
    confirmEmailLink(client, href),
  ])
  assert.deepEqual(results, [session, session])
  assert.equal(calls, 1)
})

test('waits for automatic Supabase session initialization for ordinary callbacks', async () => {
  const session = { user: { id: 'confirmed-user' } }
  const client = { auth: { getSession: async () => ({ data: { session }, error: null }) } }
  assert.equal(await confirmEmailLink(client, 'https://spendwise.example/auth/callback'), session)
})

test('rejects expired links even when the browser already has a session', async () => {
  await assert.rejects(
    confirmEmailLink({}, 'https://spendwise.example/auth/callback#error_code=otp_expired'),
    /expired/,
  )
})

test('propagates verification failures and rejects unrelated token types', async () => {
  const client = { auth: { verifyOtp: async () => ({ error: new Error('Token expired') }) } }
  await assert.rejects(
    confirmEmailLink(client, 'https://spendwise.example/auth/callback?token_hash=expired'),
    /Token expired/,
  )
  await assert.rejects(
    confirmEmailLink({}, 'https://spendwise.example/auth/callback?token_hash=token&type=recovery'),
    /not an email confirmation/,
  )
})
