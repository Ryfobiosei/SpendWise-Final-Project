import { Readable } from 'node:stream'
import { createClient } from '@supabase/supabase-js'
import { createExtractionHandler } from '../supabase/functions/extract-expenses/handler.js'
import {
  statementSchema,
  statementInstructions,
  normalizeStatement,
} from '../supabase/functions/extract-statement/statement.js'

export function localModelReader(kind, { env, fetchImpl = fetch }) {
  return async (body) => {
    const form = new FormData()
    const extension = {
      'application/pdf': 'pdf',
      'image/jpeg': 'jpg',
      'image/png': 'png',
      'image/webp': 'webp',
    }[body.mimeType]
    form.append(
      'file',
      new Blob([Buffer.from(body.base64, 'base64')], { type: body.mimeType }),
      `document.${extension}`,
    )
    let response
    try {
      response = await fetchImpl(`http://127.0.0.1:8002/v1/finance/${kind}`, {
        method: 'POST',
        headers: env.DOCUMENT_AI_API_KEY ? { 'X-API-Key': env.DOCUMENT_AI_API_KEY } : {},
        body: form,
        signal: AbortSignal.timeout(290_000),
      })
    } catch {
      throw Object.assign(new Error('Local model unavailable'), {
        status: 503,
        safeMessage: 'Cannot connect to your document reader. Check that it is online, then retry.',
      })
    }
    if (!response.ok) {
      let detail
      try {
        detail = (await response.json()).detail
      } catch {
        /* Safe generic fallback. */
      }
      throw Object.assign(new Error('Local extraction failed'), {
        status: response.status,
        safeMessage:
          typeof detail === 'string' && detail.length <= 350
            ? detail
            : 'This file could not be read reliably. Try a clearer or smaller document.',
      })
    }
    const payload = await response.json()
    if (payload.cloud_fallback !== false || !payload.requires_review || !payload.result)
      throw new Error('Invalid local model response')
    return payload.result
  }
}

export function extractionMiddleware(env) {
  const value = (name) =>
    ({
      ...env,
      SUPABASE_URL: env.VITE_SUPABASE_URL,
      SUPABASE_ANON_KEY: env.VITE_SUPABASE_PUBLISHABLE_KEY,
      EXPENSE_EXTRACTION_PROVIDER: 'local',
    })[name]
  const handlers = Object.fromEntries(
    ['extract-expenses', 'extract-statement'].map((name) => [
      name,
      createExtractionHandler({
        createClient,
        env: value,
        localExtract: localModelReader(name === 'extract-statement' ? 'statement' : 'receipt', {
          env,
        }),
        extraction:
          name === 'extract-statement'
            ? {
                schema: statementSchema,
                instructions: statementInstructions,
                normalize: normalizeStatement,
              }
            : null,
      }),
    ]),
  )
  return async (req, res, next) => {
    const name = req.url
      ?.split('?')[0]
      .match(/^\/api\/local-ai\/(extract-expenses|extract-statement)$/)?.[1]
    if (!name) return next()
    const host = req.headers.host || ''
    // Keep this companion on the same loopback web origin. No permissive CORS.
    if (
      !/^(?:localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(host) ||
      (req.headers.origin && req.headers.origin !== `http://${host}`)
    ) {
      res.writeHead(403, { 'Content-Type': 'application/json' })
      res.end(
        JSON.stringify({ error: 'Local document reading requires the same localhost origin.' }),
      )
      return
    }
    try {
      const response = await handlers[name](
        new Request(`http://${host}${req.url}`, {
          method: req.method,
          headers: req.headers,
          ...(req.method !== 'GET' && req.method !== 'HEAD'
            ? { body: Readable.toWeb(req), duplex: 'half' }
            : {}),
        }),
      )
      res.writeHead(response.status, Object.fromEntries(response.headers))
      res.end(Buffer.from(await response.arrayBuffer()))
    } catch {
      res.writeHead(503, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' })
      res.end(JSON.stringify({ error: 'The document could not be read. Please try again.' }))
    }
  }
}

export default function localExtractionPlugin(env) {
  const register = (server) => {
    if (env.VITE_DOCUMENT_EXTRACTION_PROVIDER === 'local')
      server.middlewares.use(extractionMiddleware(env))
  }
  return {
    name: 'spendwise-local-extraction',
    configureServer: register,
    configurePreviewServer: register,
  }
}
