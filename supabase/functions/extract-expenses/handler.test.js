import assert from 'node:assert/strict'
import test from 'node:test'
import { createExtractionHandler, normalizeDocumentExtraction } from './handler.js'

const extracted = () => ({
  merchant: 'Market',
  date: '2026-11-04',
  currency: 'GHS',
  items: [
    { description: 'Rice', amount: 30, confidence: 'high' },
    { description: 'Soap', amount: 15, confidence: 'medium' },
  ],
  total: 50,
  tax: 5,
  discount: 0,
  fees: 0,
  warnings: [],
})
const validBody = () => ({
  base64: btoa('\x89PNG\r\n\x1a\nfixture'),
  mimeType: 'image/png',
  currency: 'GHS',
})
function fixture(overrides = {}) {
  const calls = []
  const env = {
    SUPABASE_URL: 'https://example.supabase.co',
    SUPABASE_ANON_KEY: 'public-key',
    EXPENSE_EXTRACTION_PROVIDER: 'openai',
    OPENAI_API_KEY: 'secret-test-key',
    ...overrides.env,
  }
  const handler = createExtractionHandler({
    env: (name) => env[name],
    createClient: (_url, key, options) => {
      calls.push({ key, options })
      return {
        auth: {
          getUser: async (token) => ({
            data: { user: overrides.invalidAuth ? null : { id: 'owner' } },
            error: token === 'valid-token' ? null : {},
          }),
        },
        rpc: async (name) => {
          calls.push(name)
          return {
            data: overrides.limited ? false : true,
            error: overrides.missingMigration ? {} : null,
          }
        },
      }
    },
    fetchImpl: async (url, options) => {
      calls.push({
        url,
        options,
        body: typeof options.body === 'string' ? JSON.parse(options.body) : options.body,
      })
      if (overrides.geminiFailureStatus && url.includes('generativelanguage.googleapis.com'))
        return new Response('{}', { status: overrides.geminiFailureStatus })
      if (overrides.geminiNetworkError && url.includes('generativelanguage.googleapis.com'))
        throw new Error('Gemini network error')
      if (
        overrides.kimiPdf &&
        url === 'https://api.moonshot.ai/v1/files' &&
        options.method === 'POST'
      )
        return Response.json({ id: 'file_receipt_1' })
      if (overrides.kimiPdf && url.endsWith('/content'))
        return new Response('Merchant: Market\nTotal: GHS 50.00')
      if (overrides.kimiPdf && url.endsWith('/file_receipt_1') && options.method === 'DELETE')
        return Response.json({ deleted: true })
      if (overrides.providerStatus) return new Response('{}', { status: overrides.providerStatus })
      return Response.json(
        overrides.output || {
          status: 'completed',
          output: [
            {
              type: 'message',
              content: [{ type: 'output_text', text: JSON.stringify(extracted()) }],
            },
          ],
        },
      )
    },
  })
  const request = (body = validBody(), headers = {}) =>
    new Request('https://example.supabase.co/functions/v1/extract-expenses', {
      method: 'POST',
      headers: {
        Authorization: 'Bearer valid-token',
        'Content-Type': 'application/json',
        ...headers,
      },
      body: JSON.stringify(body),
    })
  return { handler, request, calls }
}

test('authenticated scan uses server key, no response storage, schema and no tools', async () => {
  const { handler, request, calls } = fixture()
  const response = await handler(request())
  assert.equal(response.status, 200)
  const result = await response.json()
  assert.equal(result.total, 50)
  assert.equal(result.items.length, 2)
  assert.match(result.warnings.join(' '), /Soap/)
  const provider = calls.find((call) => call.url)
  assert.equal(provider.url, 'https://api.openai.com/v1/responses')
  assert.equal(provider.options.headers.Authorization, 'Bearer secret-test-key')
  assert.equal(provider.body.store, false)
  assert.equal(provider.body.tools, undefined)
  assert.equal(provider.body.text.format.strict, true)
  assert.equal(provider.body.input[0].content[1].type, 'input_image')
  assert.match(provider.body.instructions, /untrusted evidence/)
  assert.equal(calls[0].key, 'public-key')
  assert.equal(calls[0].options.global.headers.Authorization, 'Bearer valid-token')
})

test('Gemini supports images and PDF with the same validated review schema', async () => {
  for (const mimeType of ['image/png', 'application/pdf']) {
    const { handler, request, calls } = fixture({
      env: { EXPENSE_EXTRACTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'gemini-test-key' },
      output: {
        candidates: [
          { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(extracted()) }] } },
        ],
      },
    })
    const body =
      mimeType === 'application/pdf'
        ? { base64: btoa('%PDF-1.4 fixture'), mimeType, currency: 'GHS' }
        : validBody()
    const response = await handler(request(body))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).total, 50)
    const call = calls.find((item) => item.url)
    assert.match(call.url, /generativelanguage.googleapis.com/)
    assert.equal(call.url.includes('gemini-test-key'), false)
    assert.equal(call.options.headers['x-goog-api-key'], 'gemini-test-key')
    assert.equal(call.body.contents[0].parts[1].inlineData.mimeType, mimeType)
    assert.equal(call.body.generationConfig.responseMimeType, 'application/json')
    assert.equal(call.body.tools, undefined)
  }
})

test('Gemini rejects blocked and incomplete output and reports quota limits', async () => {
  for (const output of [
    { promptFeedback: { blockReason: 'SAFETY' } },
    { candidates: [{ finishReason: 'MAX_TOKENS' }] },
  ]) {
    const { handler, request } = fixture({
      env: { EXPENSE_EXTRACTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'test' },
      output,
    })
    assert.equal((await handler(request())).status, 422)
  }
  const { handler, request } = fixture({
    env: { EXPENSE_EXTRACTION_PROVIDER: 'gemini', GEMINI_API_KEY: 'test' },
    providerStatus: 429,
  })
  assert.equal((await handler(request())).status, 429)
})

test('Gemini remains the primary scanner when no provider is selected', async () => {
  const output = {
    candidates: [
      { finishReason: 'STOP', content: { parts: [{ text: JSON.stringify(extracted()) }] } },
    ],
  }
  const { handler, request, calls } = fixture({
    env: { EXPENSE_EXTRACTION_PROVIDER: undefined, GEMINI_API_KEY: 'gemini-test-key' },
    output,
  })
  assert.equal((await handler(request())).status, 200)
  assert.match(calls.find((call) => call.url).url, /generativelanguage.googleapis.com/)
})

test('Gemini automatically retries transient failures through configured Kimi backup', async () => {
  const kimiOutput = {
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(extracted()) } }],
  }
  for (const overrides of [
    { geminiFailureStatus: 429 },
    { geminiFailureStatus: 503 },
    { geminiNetworkError: true },
  ]) {
    const { handler, request, calls } = fixture({
      ...overrides,
      env: {
        EXPENSE_EXTRACTION_PROVIDER: 'gemini',
        GEMINI_API_KEY: 'gemini-test-key',
        KIMI_API_KEY: 'kimi-test-key',
      },
      output: kimiOutput,
    })
    const response = await handler(request())
    assert.equal(response.status, 200)
    const providerUrls = calls.filter((call) => call?.url).map((call) => call.url)
    assert.equal(
      providerUrls.filter((url) => url.includes('generativelanguage.googleapis.com')).length,
      1,
    )
    assert.equal(
      providerUrls.filter((url) => url === 'https://api.moonshot.ai/v1/chat/completions').length,
      1,
    )
  }
})

test('Kimi is a selectable image and PDF backup with structured output', async () => {
  const output = {
    choices: [{ finish_reason: 'stop', message: { content: JSON.stringify(extracted()) } }],
  }
  for (const mimeType of ['image/png', 'application/pdf']) {
    const { handler, request, calls } = fixture({
      env: { EXPENSE_EXTRACTION_PROVIDER: 'kimi', KIMI_API_KEY: 'kimi-test-key' },
      output,
      kimiPdf: mimeType === 'application/pdf',
    })
    const body =
      mimeType === 'application/pdf'
        ? { base64: btoa('%PDF-1.4 fixture'), mimeType, currency: 'GHS' }
        : validBody()
    const response = await handler(request(body))
    assert.equal(response.status, 200)
    assert.equal((await response.json()).total, 50)
    const chat = calls.find((call) => call.url === 'https://api.moonshot.ai/v1/chat/completions')
    assert.equal(chat.options.headers.Authorization, 'Bearer kimi-test-key')
    assert.equal(chat.body.tools, undefined)
    assert.equal(chat.body.tool_choice, 'none')
    assert.deepEqual(chat.body.response_format, { type: 'json_object' })
    assert.match(chat.body.messages[0].content, /untrusted evidence/)
    if (mimeType === 'image/png') assert.equal(chat.body.messages[1].content[1].type, 'image_url')
    else {
      assert.equal(
        calls.some((call) => call?.url === 'https://api.moonshot.ai/v1/files'),
        true,
      )
      assert.equal(
        calls.some(
          (call) => call?.url?.endsWith('/file_receipt_1') && call.options.method === 'DELETE',
        ),
        true,
      )
    }
  }
})

test('invalid auth is rejected before reading or forwarding a document', async () => {
  const { handler, request, calls } = fixture({ invalidAuth: true })
  const response = await handler(request())
  assert.equal(response.status, 401)
  assert.equal(
    calls.some((call) => call.url),
    false,
  )
  assert.equal(calls.includes('claim_expense_extraction'), false)
})

test('PDF documents use input_file with a data URI', async () => {
  const { handler, request, calls } = fixture()
  const response = await handler(
    request({ base64: btoa('%PDF-1.4\nfixture'), mimeType: 'application/pdf', currency: 'GHS' }),
  )
  assert.equal(response.status, 200)
  const input = calls.find((call) => call.url).body.input[0].content[1]
  assert.equal(input.type, 'input_file')
  assert.match(input.file_data, /^data:application\/pdf;base64,/)
})

test('file signatures, unsupported MIME, and oversized body are rejected', async () => {
  const { handler, request, calls } = fixture()
  assert.equal(
    (await handler(request({ ...validBody(), base64: btoa('not an image') }))).status,
    400,
  )
  assert.equal((await handler(request({ ...validBody(), mimeType: 'image/svg+xml' }))).status, 400)
  assert.equal((await handler(request(validBody(), { 'Content-Length': '99999999' }))).status, 413)
  assert.equal(
    calls.some((call) => call.url),
    false,
  )
})

test('rate-limited accounts cannot reach the paid provider', async () => {
  const { handler, request, calls } = fixture({ limited: true })
  assert.equal((await handler(request())).status, 429)
  assert.equal(
    calls.some((call) => call.url),
    false,
  )
})

test('missing key or migration produces actionable service-unavailable errors', async () => {
  for (const overrides of [{ env: { OPENAI_API_KEY: '' } }, { missingMigration: true }]) {
    const { handler, request, calls } = fixture(overrides)
    const response = await handler(request())
    assert.equal(response.status, 503)
    assert.equal(
      calls.some((call) => call.url),
      false,
    )
  }
})

test('configured origins restrict browser requests and retain native access', async () => {
  const { handler, request } = fixture({
    env: { EXPENSE_EXTRACTION_ALLOWED_ORIGINS: 'https://spendwise.example' },
  })
  assert.equal(
    (await handler(request(validBody(), { Origin: 'https://attacker.example' }))).status,
    403,
  )
  const allowed = await handler(request(validBody(), { Origin: 'https://spendwise.example' }))
  assert.equal(allowed.headers.get('Access-Control-Allow-Origin'), 'https://spendwise.example')
  assert.equal((await handler(request())).status, 200)
})

test('incomplete and refused provider responses never become expenses', async () => {
  for (const output of [
    { status: 'incomplete', output: [] },
    { status: 'completed', output: [{ content: [{ type: 'refusal', refusal: 'No' }] }] },
  ]) {
    const { handler, request } = fixture({ output })
    assert.equal((await handler(request())).status, 422)
  }
})

test('normalizer flags inconsistent totals and invalid dates instead of silently fixing', () => {
  const result = normalizeDocumentExtraction({ ...extracted(), date: '2026-02-31', total: 100 })
  assert.equal(result.date, null)
  assert.equal(result.total, 100)
  assert.match(result.warnings.join(' '), /do not match/)
  assert.match(result.warnings.join(' '), /purchase date/)
})

test('uncertain amounts stay null; provider strings, excessive precision and too many items fail', () => {
  const result = normalizeDocumentExtraction({
    ...extracted(),
    items: [{ description: 'Unknown item', amount: null, confidence: 'low' }],
  })
  assert.equal(result.items[0].amount, null)
  for (const value of ['12', -1, 0.001, Infinity])
    assert.throws(() => normalizeDocumentExtraction({ ...extracted(), total: value }))
  assert.throws(() =>
    normalizeDocumentExtraction({
      ...extracted(),
      items: Array.from({ length: 101 }, () => extracted().items[0]),
    }),
  )
})
