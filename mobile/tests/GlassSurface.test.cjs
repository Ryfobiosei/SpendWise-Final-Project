const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const mobileRoot = path.resolve(__dirname, '..')
const mobileRequire = createRequire(path.join(mobileRoot, 'package.json'))
const babel = mobileRequire('@babel/core')
const React = mobileRequire('react')
const filename = path.resolve(__dirname, '../src/components/ui/GlassSurface.js')
const { code } = babel.transformFileSync(filename, {
  presets: [mobileRequire.resolve('babel-preset-expo')],
})
const absoluteFill = { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0 }
const flatten = (style) =>
  Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {}
const materialModule = { exports: {} }
vm.runInNewContext(
  babel.transformFileSync(path.resolve(__dirname, '../src/platform/android/materialTheme.js'), {
    presets: [mobileRequire.resolve('babel-preset-expo')],
  }).code,
  { module: materialModule, exports: materialModule.exports },
)

function loadSurface({ blur = false, glass = false, platform = 'ios' } = {}) {
  const available = (name) => (name === 'ExpoBlur' ? blur : name === 'ExpoGlassEffect' && glass)
  const native = {
    AccessibilityInfo: {},
    Platform: { OS: platform },
    // RN 0.88 exposes absoluteFill, but no longer exposes absoluteFillObject.
    StyleSheet: { absoluteFill, hairlineWidth: 0.5, create: (styles) => styles, flatten },
    View: 'View',
  }
  const module = { exports: {} }
  vm.runInNewContext(
    code,
    {
      module,
      exports: module.exports,
      process,
      expo: { getViewConfig: (name) => (available(name) ? {} : null) },
      require(name) {
        if (name === 'react') return { ...React, useSyncExternalStore: () => false }
        if (name === 'react-native') return native
        if (name === '../../platform/android/materialTheme') return materialModule.exports
        if (name === 'expo')
          return { requireOptionalNativeModule: (name) => (available(name) ? {} : null) }
        if (name === 'expo-blur') return { BlurView: 'BlurView' }
        if (name === 'expo-glass-effect')
          return {
            GlassView: 'GlassView',
            isGlassEffectAPIAvailable: () => glass,
            isLiquidGlassAvailable: () => glass,
          }
        return mobileRequire(name)
      },
    },
    { filename },
  )
  return module.exports.default
}

function nodes(element) {
  if (!element || typeof element !== 'object') return []
  return [element, ...React.Children.toArray(element.props?.children).flatMap(nodes)]
}

function verifyOverlays(tree, count) {
  const overlays = nodes(tree).filter((element) => element.props.pointerEvents === 'none')
  assert.equal(overlays.length, count)
  for (const overlay of overlays) {
    const style = flatten(overlay.props.style)
    for (const [property, expected] of Object.entries(absoluteFill)) {
      assert.equal(
        style[property],
        expected,
        `Decorative overlay must set ${property} without occupying row layout`,
      )
    }
  }
  assert.equal(nodes(tree).filter((element) => element.type === 'MonthLabel').length, 1)
}

test('card and control rims stay outside row layout with the RN 0.88 StyleSheet API', () => {
  for (const [variant, glass, expectedHost] of [
    ['card', false, 'View'],
    ['control', false, 'View'], // Existing development binary without native glass or blur.
    ['control', true, 'GlassView'],
  ]) {
    const Surface = loadSurface({ glass })
    const tree = Surface({
      variant,
      style: { flexDirection: 'row', borderRadius: 15 },
      children: React.createElement('MonthLabel'),
    })
    assert.equal(tree.type, expectedHost)
    assert.equal(flatten(tree.props.style).flexDirection, 'row')
    verifyOverlays(tree, 1)
  }
})

test('blur fallback tint and rim both fill the surface without adding layout children', () => {
  const Surface = loadSurface({ blur: true })
  const tree = Surface({
    variant: 'control',
    colorScheme: 'light',
    children: React.createElement('MonthLabel'),
  })
  assert.equal(tree.type, 'BlurView')
  verifyOverlays(tree, 2)
})

test('Android forms remain opaque while dragging, in either theme, without glass overlays', () => {
  const Surface = loadSurface({ platform: 'android', glass: true, blur: true })
  for (const colorScheme of ['light', 'dark']) {
    for (const variant of ['card', 'control', 'selection']) {
      const surfaces = ['regular', 'clear'].map((effectStyle) =>
        Surface({ colorScheme, variant, effectStyle, children: React.createElement('MonthLabel') }),
      )
      for (const tree of surfaces) {
        assert.equal(tree.type, 'View')
        assert.match(flatten(tree.props.style).backgroundColor, /^#[0-9a-f]{6}$/i)
        verifyOverlays(tree, 0)
      }
      assert.equal(
        flatten(surfaces[0].props.style).backgroundColor,
        flatten(surfaces[1].props.style).backgroundColor,
      )
    }
  }
})
