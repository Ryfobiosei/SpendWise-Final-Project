const { spawnSync } = require('node:child_process')
const path = require('node:path')
const { syncIosPermissions } = require('./sync-ios-permissions.cjs')
syncIosPermissions(path.resolve(__dirname, '..'))
// Expo opens a shared development URL after installation. Launch the exact
// release bundle last so another installed development app cannot claim it.
const args = process.argv.slice(2)
const build = spawnSync('npx', ['expo', 'run:ios', '--configuration', 'Release', ...args], {
  stdio: 'inherit',
})
if (build.status !== 0) process.exit(build.status || 1)
const launch = spawnSync('xcrun', ['simctl', 'launch', 'booted', 'com.ryfobiosei.spendwise'], {
  stdio: 'inherit',
})
process.exit(launch.status || 0)
