const fs = require('node:fs/promises')
const path = require('node:path')
const { IOSConfig, withDangerousMod } = require('expo/config-plugins')

// Xcode's Run button installs a self-contained app on the phone. Expo CLI can
// still select Debug explicitly for Metro and Fast Refresh during development.
async function configureIosRunScheme(projectRoot) {
  const name = IOSConfig.XcodeUtils.getProjectName(projectRoot)
  const schemePath = path.join(
    projectRoot,
    'ios',
    `${name}.xcodeproj`,
    'xcshareddata',
    'xcschemes',
    `${name}.xcscheme`,
  )
  const source = await fs.readFile(schemePath, 'utf8')
  const launchConfiguration = /(<LaunchAction\b[^>]*\bbuildConfiguration\s*=\s*")[^"]*(")/
  if (!launchConfiguration.test(source))
    throw new Error(`Cannot find Run configuration in ${schemePath}`)
  const updated = source.replace(launchConfiguration, '$1Release$2')
  if (updated !== source) await fs.writeFile(schemePath, updated)
  return schemePath
}

module.exports = (config) =>
  withDangerousMod(config, [
    'ios',
    async (mod) => {
      await configureIosRunScheme(mod.modRequest.projectRoot)
      return mod
    },
  ])

module.exports.configureIosRunScheme = configureIosRunScheme
