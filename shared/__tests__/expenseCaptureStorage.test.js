import assert from 'node:assert/strict'
import test from 'node:test'
import { extractExpenseDocument } from '../expenseCaptureStorage.js'

const validPng = btoa('\x89PNG\r\n\x1a\nfixture')
const clientFor = (status, payload) => ({
  auth: {
    getSession: async () => ({ data: { session: { access_token: 'access-token' } }, error: null }),
  },
  functions: {
    invoke: async () => ({
      data: null,
      error: {
        context: new Response(JSON.stringify(payload), {
          status,
          headers: { 'Content-Type': 'application/json' },
        }),
      },
    }),
  },
})

test('receipt scans retain the server’s safe rate-limit explanation', async () => {
  await assert.rejects(
    extractExpenseDocument(
      clientFor(429, {
        error: 'The scanning limit was reached. Try again later or enter the details manually.',
      }),
      { base64: validPng, mimeType: 'image/png' },
    ),
    /The scanning limit was reached/,
  )
})

test('receipt scans retain safe provider-credit errors without reading an API key', async () => {
  await assert.rejects(
    extractExpenseDocument(
      clientFor(402, {
        error: 'Receipt scanning is unavailable because the service account has no API credit.',
      }),
      { base64: validPng, mimeType: 'image/png' },
    ),
    /no API credit/,
  )
})
