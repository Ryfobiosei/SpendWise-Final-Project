import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync, statSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const candidates = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard', '-z'],
  {
    cwd: root,
    encoding: 'utf8',
  },
)
  .split('\0')
  .filter(Boolean)
const problems = []
const generated =
  /(^|\/)(node_modules|dist|dist-ssr|\.expo|\.venv|__pycache__|\.pytest_cache|\.gradle|Pods|coverage)(\/|$)|(^|\/)\.DS_Store$/
const credentials = /(^|\/)\.env(?:\.|$)|\.(?:pem|key|p8|p12|jks|keystore|mobileprovision)$/
const secrets = [
  ['private key', /-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----/],
  ['provider secret', /\bsk-(?:proj-|svcacct-)?[A-Za-z0-9_-]{40,}\b/],
  ['Google API key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['Supabase secret', /\bsb_secret_[A-Za-z0-9_-]{20,}\b/],
]
for (const file of new Set(candidates)) {
  const absolute = new URL(file, new URL('../', import.meta.url))
  if (!existsSync(absolute) || !statSync(absolute).isFile()) continue
  if (generated.test(file) || /^(?:mobile\/)?(?:ios|android)\//.test(file))
    problems.push(`${file}: generated artifact`)
  if (credentials.test(file) && !/\.example$/.test(file))
    problems.push(`${file}: local credentials or signing material`)
  if (!/\.(?:[cm]?js|jsx|ts|json|md|toml|yml|yaml|txt|sql|py)$/.test(file)) continue
  const source = readFileSync(absolute, 'utf8')
  for (const [label, pattern] of secrets) {
    if (pattern.test(source)) problems.push(`${file}: possible ${label} (value withheld)`)
  }
  if (file.endsWith('.md')) {
    for (const match of source.matchAll(/\]\(([^)#\s]+)(?:#[^)]+)?\)/g)) {
      const target = match[1]
      if (/^(?:[a-z]+:|#)/i.test(target)) continue
      if (!existsSync(resolve(dirname(fileURLToPath(absolute)), decodeURI(target)))) {
        problems.push(`${file}: broken relative link to ${target}`)
      }
    }
  }
}
if (problems.length) {
  console.error(problems.join('\n'))
  process.exitCode = 1
} else {
  console.log(
    'Repository file check passed: no generated artifacts, local env files, or recognized secrets in Git candidates.',
  )
}
