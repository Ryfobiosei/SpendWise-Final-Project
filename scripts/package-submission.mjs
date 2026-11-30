import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { copyFile, mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const requested = process.argv[2]
if (!requested)
  throw new Error('Usage: npm run package:submission -- /absolute/path/to/new-submission-folder')
const output = path.resolve(requested)
const relativeOutput = path.relative(root, output)
if (!relativeOutput.startsWith('..' + path.sep) && relativeOutput !== '..')
  throw new Error('Choose a destination outside the repository.')
try {
  await stat(output)
  throw new Error('The submission folder already exists. Choose a new destination.')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
execFileSync(process.execPath, ['scripts/check-repository.mjs'], { cwd: root, stdio: 'inherit' })
const candidates = [
  ...new Set(
    execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard', '-z'], {
      cwd: root,
      encoding: 'utf8',
    })
      .split('\0')
      .filter(Boolean),
  ),
].sort()
const excluded =
  /(^|\/)(node_modules|dist|dist-ssr|\.git|\.expo|\.local-run|\.venv|__pycache__|\.pytest_cache|\.gradle|\.kotlin|Pods|build|coverage|\.temp|\.branches)(\/|$)|(^|\/)\.DS_Store$|^(?:mobile\/)?(?:ios|android)\//
const credentials = /(^|\/)\.env(?:\.|$)|\.(?:pem|key|p8|p12|jks|keystore|mobileprovision)$/
const manifest = []
await mkdir(output, { recursive: true })
for (const file of candidates) {
  if (excluded.test(file) || (credentials.test(file) && !file.endsWith('.example'))) continue
  const source = path.join(root, file)
  let info
  try {
    info = await stat(source)
  } catch (error) {
    if (error.code === 'ENOENT') continue
    throw error
  }
  if (!info.isFile()) continue
  const target = path.join(output, file)
  await mkdir(path.dirname(target), { recursive: true })
  await copyFile(source, target)
  manifest.push({
    path: file,
    bytes: info.size,
    sha256: createHash('sha256')
      .update(await readFile(target))
      .digest('hex'),
  })
}
await writeFile(
  path.join(output, 'SUBMISSION-MANIFEST.json'),
  JSON.stringify({ files: manifest }, null, 2) + '\n',
)
const archive = `${output}.tar.gz`
try {
  await stat(archive)
  throw new Error('The archive already exists. Choose a new destination.')
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
execFileSync('tar', ['-czf', archive, '-C', path.dirname(output), path.basename(output)], {
  env: { ...process.env, COPYFILE_DISABLE: '1' },
})
console.log(
  `Submission ready: ${manifest.length} source/documentation files\nFolder: ${output}\nArchive: ${archive}`,
)
