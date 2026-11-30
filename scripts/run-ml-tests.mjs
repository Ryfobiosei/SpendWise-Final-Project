import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { resolve } from 'node:path'

const localPython =
  process.platform === 'win32'
    ? resolve('ml/.venv/Scripts/python.exe')
    : resolve('ml/.venv/bin/python')
const python =
  process.env.PYTHON ||
  (existsSync(localPython) ? localPython : process.platform === 'win32' ? 'python' : 'python3')
const result = spawnSync(python, ['-m', 'unittest', 'discover', '-s', 'ml/tests', '-v'], {
  cwd: process.cwd(),
  stdio: 'inherit',
})
if (result.error) {
  console.error(`Could not start ${python}: ${result.error.message}`)
  process.exitCode = 1
} else {
  process.exitCode = result.status ?? 1
}
