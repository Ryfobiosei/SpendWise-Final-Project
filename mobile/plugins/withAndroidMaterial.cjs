const {
  withAndroidStyles,
  withAndroidColors,
  withAndroidColorsNight,
  withAppBuildGradle,
} = require('expo/config-plugins')

const palette = {
  colorPrimary: ['#176b50', '#8bd3aa'],
  colorOnPrimary: ['#ffffff', '#152a20'],
  colorPrimaryContainer: ['#ccebd9', '#28513c'],
  colorOnPrimaryContainer: ['#0b5138', '#c6efd5'],
  colorSecondary: ['#4f6357', '#aecdb7'],
  colorSurface: ['#f5f8f3', '#101b15'],
  colorOnSurface: ['#182622', '#edf3ef'],
  colorSurfaceContainer: ['#e9efe7', '#1d2b22'],
  colorSurfaceContainerHigh: ['#e2eadf', '#28392d'],
  colorSurfaceContainerHighest: ['#dce5d9', '#314335'],
  colorOnSurfaceVariant: ['#56665d', '#b7c7bb'],
  colorOutline: ['#728278', '#8c9e91'],
  colorOutlineVariant: ['#c2cfc3', '#405347'],
}
const resourceName = (name) => `spendwise_${name.toLowerCase()}`

function applyStyles(xml) {
  const theme = xml.resources.style.find((style) => style.$.name === 'AppTheme')
  if (!theme) throw new Error('SpendWise Android AppTheme was not generated.')
  theme.$.parent = 'Theme.Material3.DayNight.NoActionBar'
  theme.item ||= []
  for (const name of Object.keys(palette)) {
    const value = `@color/${resourceName(name)}`
    const item = theme.item.find((entry) => entry.$.name === name)
    if (item) item._ = value
    else theme.item.push({ $: { name }, _: value })
  }
  return xml
}

function applyColors(xml, dark = false) {
  xml.resources ||= {}
  xml.resources.color ||= []
  for (const [role, values] of Object.entries(palette)) {
    const name = resourceName(role)
    const item = xml.resources.color.find((entry) => entry.$.name === name)
    if (item) item._ = values[dark ? 1 : 0]
    else xml.resources.color.push({ $: { name }, _: values[dark ? 1 : 0] })
  }
  return xml
}

module.exports = (config) => {
  config = withAndroidStyles(config, (mod) => {
    mod.modResults = applyStyles(mod.modResults)
    return mod
  })
  config = withAndroidColors(config, (mod) => {
    mod.modResults = applyColors(mod.modResults)
    return mod
  })
  config = withAndroidColorsNight(config, (mod) => {
    mod.modResults = applyColors(mod.modResults, true)
    return mod
  })
  // Native folders are generated; keep release cache invalidation reproducible.
  return withAppBuildGradle(config, (mod) => {
    if (!mod.modResults.contents.includes('spendwiseReleaseSigning')) {
      mod.modResults.contents = mod.modResults.contents.replace(
        'android {',
        `// spendwiseReleaseSigning: a store artifact must never use the public debug key.
def spendwiseReleaseStoreFile = findProperty('SPENDWISE_RELEASE_STORE_FILE')
def spendwiseReleaseStorePassword = findProperty('SPENDWISE_RELEASE_STORE_PASSWORD')
def spendwiseReleaseKeyAlias = findProperty('SPENDWISE_RELEASE_KEY_ALIAS')
def spendwiseReleaseKeyPassword = findProperty('SPENDWISE_RELEASE_KEY_PASSWORD')

android {`,
      )
      mod.modResults.contents = mod.modResults.contents.replace(
        'signingConfigs {',
        `signingConfigs {
        if (spendwiseReleaseStoreFile && spendwiseReleaseStorePassword && spendwiseReleaseKeyAlias && spendwiseReleaseKeyPassword) {
            release {
                storeFile file(spendwiseReleaseStoreFile)
                storePassword spendwiseReleaseStorePassword
                keyAlias spendwiseReleaseKeyAlias
                keyPassword spendwiseReleaseKeyPassword
            }
        }`,
      )
      mod.modResults.contents = mod.modResults.contents.replace(
        /(release\s*\{[\s\S]*?)signingConfig signingConfigs\.debug/,
        `$1if (spendwiseReleaseStoreFile && spendwiseReleaseStorePassword && spendwiseReleaseKeyAlias && spendwiseReleaseKeyPassword) {
                signingConfig signingConfigs.release
            }`,
      )
    }
    if (!mod.modResults.contents.includes('spendwiseSharedBundleInputs')) {
      mod.modResults.contents += `
// spendwiseSharedBundleInputs: shared capture services are outside mobile/.
tasks.configureEach { task ->
    if (task.name.startsWith("createBundle") && task.name.endsWith("JsAndAssets")) {
        task.inputs.dir(new File(rootDir.parentFile, "../shared"))
    }
}
`
    }
    return mod
  })
}

module.exports.applyStyles = applyStyles
module.exports.applyColors = applyColors
