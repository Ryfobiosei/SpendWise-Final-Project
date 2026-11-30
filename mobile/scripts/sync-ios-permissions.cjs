const fs = require('node:fs')
const path = require('node:path')
const plist = require('@expo/plist').default
const { IOSConfig } = require('expo/config-plugins')

// Expo skips prebuild when ios/ already exists. Keep the generated native
// privacy strings in sync before Xcode builds that existing project.
function syncIosPermissions(projectRoot, infoPlistPath) {
  const config = JSON.parse(fs.readFileSync(path.join(projectRoot, 'app.json'), 'utf8')).expo
  const descriptions = {}
  for (const key of ['NSCameraUsageDescription', 'NSPhotoLibraryUsageDescription']) {
    const value = config.ios?.infoPlist?.[key]
    if (typeof value !== 'string' || !value.trim())
      throw new Error(`Receipt capture requires ${key} in app.json before building iOS.`)
    descriptions[key] = value
  }
  if (!infoPlistPath && !fs.existsSync(path.join(projectRoot, 'ios'))) return
  const target = infoPlistPath || IOSConfig.Paths.getInfoPlistPath(projectRoot)
  const contents = plist.parse(fs.readFileSync(target, 'utf8'))
  if (Object.entries(descriptions).some(([key, value]) => contents[key] !== value)) {
    fs.writeFileSync(target, plist.build({ ...contents, ...descriptions }))
  }
}

module.exports = { syncIosPermissions }
