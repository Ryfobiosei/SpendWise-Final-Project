const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const vm = require('node:vm')
const { test } = require('node:test')
const { createRequire } = require('node:module')

const mobileRoot = path.resolve(__dirname, '..')
const mobileRequire = createRequire(path.join(mobileRoot, 'package.json'))
const babel = mobileRequire('@babel/core')
const componentRoot = path.resolve(__dirname, '../src/components/ui/icons')

function loadIcon({ platform = 'ios', registered = () => false, svgThrows = false } = {}) {
  const cache = new Map()
  const probes = []
  let svgRequires = 0
  const native = {
    Image: 'CoreImage',
    Platform: { OS: platform },
    UIManager: {
      hasViewManagerConfig(name) {
        probes.push(name)
        return registered(name)
      },
      getViewManagerConfig() {
        throw new Error('Must use the Bridgeless-safe registration API')
      },
    },
  }
  const svg = {
    default: 'NativeSvg',
    Circle: 'NativeCircle',
    Path: 'NativePath',
    Rect: 'NativeRect',
  }
  function evaluate(filename) {
    if (cache.has(filename)) return cache.get(filename).exports
    const module = { exports: {} }
    cache.set(filename, module)
    const { code } = babel.transformFileSync(filename, {
      presets: [mobileRequire.resolve('babel-preset-expo')],
    })
    const sandboxRequire = (name) => {
      if (name === 'react-native') return native
      if (name === 'react-native-svg') {
        svgRequires += 1
        if (svgThrows) throw new Error('Missing SVG module')
        return { __esModule: true, ...svg }
      }
      if (name.endsWith('.png')) return path.resolve(path.dirname(filename), name)
      if (name.startsWith('.')) return evaluate(path.resolve(path.dirname(filename), `${name}.js`))
      return mobileRequire(name)
    }
    vm.runInNewContext(
      code,
      { module, exports: module.exports, require: sandboxRequire, process },
      { filename },
    )
    return module.exports
  }
  const exports = evaluate(path.join(componentRoot, 'Icon.js'))
  return { ...exports, probes, svgRequires: () => svgRequires }
}

test('a binary missing RNSVGPath never evaluates react-native-svg and renders the matching tinted asset', () => {
  const icon = loadIcon({ registered: (name) => name !== 'RNSVGPath' })
  assert.equal(icon.svgRequires(), 0)
  assert.ok(icon.probes.includes('RNSVGPath'))
  const rendered = icon.default({ name: 'Overview', size: 28, color: '#d8edab', active: true })
  assert.equal(rendered.type, 'CoreImage')
  assert.match(rendered.props.source, /overview-active\.png$/)
  assert.equal(rendered.props.style[0].tintColor, '#d8edab')
  assert.equal(rendered.props.style[0].width, 28)
  assert.ok(fs.existsSync(rendered.props.source))
})

test('a binary with all SVG views retains the native vector renderer', () => {
  const icon = loadIcon({ registered: () => true })
  assert.equal(icon.svgRequires(), 1)
  assert.equal(icon.default({ name: 'Activity' }).type, 'NativeSvg')
  assert.deepEqual(Array.from(icon.probes), [
    'RNSVGSvgView',
    'RNSVGGroup',
    'RNSVGPath',
    'RNSVGCircle',
    'RNSVGRect',
  ])
})

test('Android probes its own root view and web uses SVG without native probes', () => {
  const android = loadIcon({ platform: 'android', registered: () => true })
  assert.equal(android.probes[0], 'RNSVGSvgViewAndroid')
  assert.equal(android.default({}).type, 'NativeSvg')
  const web = loadIcon({ platform: 'web' })
  assert.equal(web.probes.length, 0)
  assert.equal(web.svgRequires(), 1)
  assert.equal(web.default({}).type, 'NativeSvg')
})

test('failed capability queries or an incomplete SVG module still render core images', () => {
  const unavailable = loadIcon({
    registered: () => {
      throw new Error('Interop unavailable')
    },
  })
  assert.equal(unavailable.svgRequires(), 0)
  assert.equal(unavailable.default({ name: 'plus' }).type, 'CoreImage')
  const incomplete = loadIcon({ registered: () => true, svgThrows: true })
  assert.equal(incomplete.default({ name: 'unrecognized-icon' }).type, 'CoreImage')
  assert.match(incomplete.default({ name: 'unrecognized-icon' }).props.source, /fallback\.png$/)
})

test('every generated image exists with a 96px RGBA canvas', () => {
  const assetMap = fs.readFileSync(path.join(componentRoot, 'iconAssets.js'), 'utf8')
  const assetPaths = [...assetMap.matchAll(/require\('([^']+\.png)'\)/g)].map((match) => match[1])
  assert.equal(assetPaths.length, 110)
  for (const relativePath of assetPaths) {
    const png = fs.readFileSync(path.resolve(componentRoot, relativePath))
    assert.equal(png.subarray(1, 4).toString(), 'PNG')
    assert.equal(png.readUInt32BE(16), 96, relativePath)
    assert.equal(png.readUInt32BE(20), 96, relativePath)
    assert.equal(png[25], 6, `${relativePath} must retain transparency`)
  }
})
