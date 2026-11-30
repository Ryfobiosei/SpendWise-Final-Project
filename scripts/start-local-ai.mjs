import { spawn } from 'node:child_process'
import { mkdir, open, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { loadEnv } from 'vite'

const root = fileURLToPath(new URL('../', import.meta.url))
const env = { ...loadEnv('development', root, ''), ...process.env }
const modelProject =
  env.DOCUMENT_AI_PROJECT || '/Users/mac/Documents/Codex/2026-11-16/hey/outputs/document-ai'
const python =
  env.DOCUMENT_AI_PYTHON ||
  '/Users/mac/Documents/Codex/2026-11-16/hey/work/document-ai-local/bin/python'
if (env.VITE_DOCUMENT_EXTRACTION_PROVIDER !== 'local' || !env.DOCUMENT_AI_API_KEY)
  throw new Error(
    'Set VITE_DOCUMENT_EXTRACTION_PROVIDER=local and a private DOCUMENT_AI_API_KEY in .env.local first.',
  )
const logs = path.join(root, '.local-run')
await mkdir(logs, { recursive: true })
const services = [
  {
    name: 'finance-model',
    command: python,
    args: [
      '-m',
      'uvicorn',
      'app.finance_api:app',
      '--host',
      '127.0.0.1',
      '--port',
      '8002',
      '--workers',
      '1',
    ],
    cwd: modelProject,
    url: 'http://127.0.0.1:8002/health',
    check: async (r) => r.ok && (await r.json()).cloud_fallback === false,
  },
  {
    name: 'spendwise',
    command: process.execPath,
    args: [
      path.join(root, 'node_modules/vite/bin/vite.js'),
      '--host',
      '127.0.0.1',
      '--port',
      '5174',
      '--strictPort',
    ],
    cwd: root,
    url: 'http://127.0.0.1:5174',
    check: async (r) => r.ok && (await r.text()).includes('/src/main.jsx'),
  },
]
async function healthy(service) {
  try {
    return await service.check(await fetch(service.url, { signal: AbortSignal.timeout(2500) }))
  } catch {
    return false
  }
}
for (const service of services) {
  if (await healthy(service)) {
    console.log(`${service.name}: already healthy`)
    continue
  }
  const log = await open(path.join(logs, `${service.name}.log`), 'a')
  const child = spawn(service.command, service.args, {
    cwd: service.cwd,
    detached: true,
    stdio: ['ignore', log.fd, log.fd],
    env: { ...env, HF_HUB_OFFLINE: '1', TRANSFORMERS_OFFLINE: '1' },
  })
  await new Promise((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', reject)
  })
  child.unref()
  await log.close()
  await writeFile(path.join(logs, `${service.name}.pid`), String(child.pid))
  let ready = false
  for (let attempt = 0; attempt < 25; attempt++) {
    if (await healthy(service)) {
      ready = true
      break
    }
    await new Promise((resolve) => setTimeout(resolve, 400))
  }
  if (!ready)
    throw new Error(
      `${service.name} did not start. Check .local-run/${service.name}.log; do not stop another service using its port.`,
    )
  console.log(`${service.name}: healthy (${service.url})`)
}
