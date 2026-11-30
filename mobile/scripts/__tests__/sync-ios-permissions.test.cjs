const assert = require('node:assert/strict')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')
const { test } = require('node:test')
const plist = require('@expo/plist').default
const { syncIosPermissions } = require('../sync-ios-permissions.cjs')

test('an existing native project receives receipt permissions without losing other settings', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spendwise-ios-permissions-'))
  try {
    const descriptions = {
      NSCameraUsageDescription: 'Receipt camera access',
      NSPhotoLibraryUsageDescription: 'Receipt photo access',
    }
    fs.writeFileSync(
      path.join(root, 'app.json'),
      JSON.stringify({ expo: { ios: { infoPlist: descriptions } } }),
    )
    const target = path.join(root, 'Info.plist')
    fs.writeFileSync(
      target,
      plist.build({
        CFBundleIdentifier: 'com.test.spendwise',
        NSCameraUsageDescription: 'old text',
        CustomFlag: true,
      }),
    )
    syncIosPermissions(root, target)
    // @expo/plist returns a null-prototype object; compare its ordinary values.
    assert.deepEqual(
      { ...plist.parse(fs.readFileSync(target, 'utf8')) },
      { CFBundleIdentifier: 'com.test.spendwise', ...descriptions, CustomFlag: true },
    )
    const first = fs.readFileSync(target, 'utf8')
    syncIosPermissions(root, target)
    assert.equal(fs.readFileSync(target, 'utf8'), first)
    fs.writeFileSync(
      path.join(root, 'app.json'),
      JSON.stringify({ expo: { ios: { infoPlist: {} } } }),
    )
    assert.throws(() => syncIosPermissions(root, target), /NSCameraUsageDescription/)
  } finally {
    fs.rmSync(root, { recursive: true, force: true })
  }
})
