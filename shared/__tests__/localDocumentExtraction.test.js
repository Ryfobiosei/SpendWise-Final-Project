import test from 'node:test'
import assert from 'node:assert/strict'
import { configureDocumentExtraction, invokeDocumentExtraction } from '../documentExtraction.js'
import { createExtractionHandler } from '../../supabase/functions/extract-expenses/handler.js'
import { localModelReader, extractionMiddleware } from '../../scripts/local-extraction-plugin.mjs'

const result = {
  merchant: 'Test Market',
  date: '2026-11-18',
  currency: 'GHS',
  items: [{ description: 'Rice', amount: 30, confidence: 'low' }],
  total: 30,
  tax: null,
  discount: null,
  fees: null,
  warnings: ['Review locally read values.'],
}
const body = { base64: btoa('\x89PNG\r\n\x1a\nfixture'), mimeType: 'image/png', currency: 'GHS' }

test('local handler preserves authentication and quota before local inference; no provider API key', async () => {
  let calls = 0
  let valid = false
  let allowed = true
  const handler = createExtractionHandler({
    env: (key) =>
      ({
        SUPABASE_URL: 'https://example.supabase.co',
        SUPABASE_ANON_KEY: 'public-key',
        EXPENSE_EXTRACTION_PROVIDER: 'local',
      })[key],
    createClient: () => ({
      auth: { getUser: async () => ({ data: { user: valid ? { id: 'owner' } : null } }) },
      rpc: async () => ({ data: allowed }),
    }),
    localExtract: async () => {
      calls++
      return result
    },
    fetchImpl: async () => {
      throw new Error('Cloud must not be used')
    },
  })
  const request = () =>
    new Request('http://localhost/api', {
      method: 'POST',
      headers: { Authorization: 'Bearer fixture' },
      body: JSON.stringify(body),
    })
  assert.equal((await handler(request())).status, 401)
  assert.equal(calls, 0)
  valid = true
  allowed = false
  assert.equal((await handler(request())).status, 429)
  assert.equal(calls, 0)
  allowed = true
  const response = await handler(request())
  assert.equal(response.status, 200)
  assert.equal((await response.json()).items[0].confidence, 'low')
  assert.equal(calls, 1)
})

test('local browser transport uses same-origin bearer request and never calls cloud fallback', async () => {
  configureDocumentExtraction('local')
  const oldFetch = globalThis.fetch
  let calls = 0
  const client = {
    auth: { getSession: async () => ({ data: { session: { access_token: 'fixture' } } }) },
    functions: {
      invoke: () => {
        throw new Error('Cloud called')
      },
    },
  }
  try {
    globalThis.fetch = async (url, options) => {
      calls++
      assert.equal(url, '/api/local-ai/extract-expenses')
      assert.equal(options.headers.Authorization, 'Bearer fixture')
      return Response.json({ error: 'Local model busy' }, { status: 503 })
    }
    const reply = await invokeDocumentExtraction(client, 'extract-expenses', { body })
    assert.equal(reply.error.context.status, 503)
    assert.equal(calls, 1)
  } finally {
    globalThis.fetch = oldFetch
    configureDocumentExtraction('cloud')
  }
})

test('model bridge sends binary multipart only to loopback and checks response contract', async () => {
  const reader = localModelReader('receipt', {
    env: { DOCUMENT_AI_API_KEY: 'fixture-local-key' },
    fetchImpl: async (url, options) => {
      assert.equal(url, 'http://127.0.0.1:8002/v1/finance/receipt')
      assert.equal(options.headers['X-API-Key'], 'fixture-local-key')
      assert.equal(options.body.get('file').type, 'image/png')
      return Response.json({ result, requires_review: true, cloud_fallback: false })
    },
  })
  assert.deepEqual(await reader(body), result)
  const failed = localModelReader('statement', {
    env: {},
    fetchImpl: async () => {
      throw new Error('offline')
    },
  })
  await assert.rejects(failed(body), /Local model unavailable/)
})

test('loopback bridge rejects cross-origin and remote-host requests before reading body', async () => {
  const middleware = extractionMiddleware({})
  for (const headers of [
    { host: 'evil.example' },
    { host: '127.0.0.1:5174', origin: 'https://evil.example' },
  ]) {
    let status
    await middleware(
      { url: '/api/local-ai/extract-statement', headers },
      {
        writeHead: (code) => {
          status = code
        },
        end: () => {},
      },
      () => assert.fail('unexpected fallback'),
    )
    assert.equal(status, 403)
  }
})

test('simulator transport uses the loopback companion with authentication', async () => {
  const oldFetch = globalThis.fetch
  configureDocumentExtraction('local', 'http://127.0.0.1:5174')
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, 'http://127.0.0.1:5174/api/local-ai/extract-statement')
      assert.equal(options.headers.Authorization, 'Bearer simulator-fixture')
      return Response.json({ complete: true })
    }
    const client = {
      auth: {
        getSession: async () => ({ data: { session: { access_token: 'simulator-fixture' } } }),
      },
      functions: {
        invoke: () => {
          throw new Error('Unexpected cloud call')
        },
      },
    }
    assert.equal(
      (await invokeDocumentExtraction(client, 'extract-statement', { body: {} })).data.complete,
      true,
    )
    assert.throws(() => configureDocumentExtraction('local', 'https://example.com'), /loopback/)
  } finally {
    globalThis.fetch = oldFetch
    configureDocumentExtraction('cloud')
  }
})
