const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const mobileRoot = path.resolve(__dirname, '..')
const mobileRequire = createRequire(path.join(mobileRoot, 'package.json'))
const React = mobileRequire('react')
const filename = path.resolve(__dirname, '../src/components/startup/LaunchScreen.js')
const { code } = mobileRequire('@babel/core').transformFileSync(filename, {
  presets: [mobileRequire.resolve('babel-preset-expo')],
})

// Exercise the actual component's effects and layout/image callbacks. The
// native splash and animation completion are controlled independently.
async function createLaunch({ reducedMotion = false, nativeAvailable = true } = {}) {
  const slots = []
  const effects = []
  const animations = []
  let cursor = 0
  let tree
  let nativeHides = 0
  let props = {
    ready: false,
    fontsLoaded: false,
    fontsSettled: false,
    children: React.createElement('Destination'),
  }
  const same = (previous, next) =>
    previous &&
    next &&
    previous.length === next.length &&
    previous.every((value, index) => Object.is(value, next[index]))
  const hooks = {
    ...React,
    useState(initializer) {
      const index = cursor++
      slots[index] ??= { value: typeof initializer === 'function' ? initializer() : initializer }
      return [
        slots[index].value,
        (value) => {
          slots[index].value = value
        },
      ]
    },
    useEffect(callback, dependencies) {
      const index = cursor++
      if (same(slots[index]?.dependencies, dependencies)) return
      const previous = slots[index]
      slots[index] = { dependencies, cleanup: previous?.cleanup }
      effects.push(() => {
        slots[index].cleanup?.()
        slots[index].cleanup = callback()
      })
    },
  }
  const module = { exports: {} }
  vm.runInNewContext(
    code,
    {
      module,
      exports: module.exports,
      process,
      require(name) {
        if (name === 'react') return hooks
        if (name === 'react-native')
          return {
            AccessibilityInfo: {
              isReduceMotionEnabled: async () => reducedMotion,
              addEventListener: () => ({ remove() {} }),
            },
            Animated: {
              Value: class {
                constructor(value) {
                  this.value = value
                }
              },
              View: 'AnimatedView',
              timing: (_value, configuration) => ({
                start: (complete) => animations.push({ ...configuration, complete }),
                stop() {},
              }),
            },
            Image: 'Image',
            Platform: { OS: 'ios' },
            StatusBar: 'StatusBar',
            Text: 'Text',
            View: 'View',
            StyleSheet: { absoluteFill: {}, create: (styles) => styles },
          }
        if (name === 'expo-splash-screen')
          return {
            preventAutoHideAsync: async () => {},
            hideAsync: async () => {
              nativeHides += 1
              if (!nativeAvailable) throw new Error('Native module unavailable')
            },
          }
        if (name === '../../lib/fonts') return { FONT_FAMILY: { heading: 'SpendWiseHeading' } }
        if (name.endsWith('.png')) return 1
        return mobileRequire(name)
      },
    },
    { filename },
  )
  const nodes = (element = tree) =>
    !element || typeof element !== 'object'
      ? []
      : [
          element,
          ...React.Children.toArray(element.props.children).flatMap((child) => nodes(child)),
        ]
  const render = () => {
    cursor = 0
    tree = module.exports.default(props)
    while (effects.length) effects.shift()()
  }
  const flush = async () => {
    // Drain native promises and state updates without completing the animation.
    for (let count = 0; count < 5; count += 1) {
      await Promise.resolve()
      render()
    }
  }
  render()
  await flush()
  return {
    animations,
    flush,
    get nativeHides() {
      return nativeHides
    },
    get splash() {
      return nodes().find((node) => node.props.accessibilityRole === 'progressbar')
    },
    get content() {
      return nodes().find((node) => node.props.importantForAccessibility)
    },
    get destination() {
      return nodes().find((node) => node.type === 'Destination')
    },
    update(next) {
      props = { ...props, ...next }
      render()
    },
    layoutSplash() {
      nodes()
        .find((node) => node.type === 'AnimatedView')
        .props.onLayout()
      render()
    },
    loadLogo() {
      nodes()
        .find((node) => node.type === 'Image')
        .props.onLoadEnd()
      render()
    },
    layoutContent() {
      this.content.props.onLayout()
      render()
    },
  }
}

test('startup keeps the logo visible until fonts, authentication, and destination layout are ready', async () => {
  const launch = await createLaunch()
  assert.ok(launch.splash)
  assert.equal(launch.destination, undefined)
  launch.layoutSplash()
  launch.loadLogo()
  await launch.flush()
  assert.equal(launch.nativeHides, 0, 'Do not expose a blank or unpainted React screen')
  launch.update({ fontsLoaded: true, fontsSettled: true })
  await launch.flush()
  assert.equal(launch.nativeHides, 1)
  assert.equal(launch.animations.length, 0, 'Authentication is still initializing')
  launch.update({ ready: true })
  assert.ok(launch.destination)
  assert.equal(launch.content.props.importantForAccessibility, 'no-hide-descendants')
  assert.equal(launch.animations.length, 0, 'The destination has not laid out yet')
  launch.layoutContent()
  assert.equal(launch.animations[0].duration, 280)
  assert.ok(launch.splash, 'The overlay remains until its animation completes')
  launch.animations[0].complete({ finished: true })
  await launch.flush()
  assert.equal(launch.splash, undefined)
  assert.equal(launch.content.props.importantForAccessibility, 'auto')
  launch.update({ children: React.createElement('Dashboard') })
  assert.equal(launch.animations.length, 1, 'Later navigation must not replay startup')
})

test('font failure and older development binaries still reach the app, with Reduce Motion respected', async () => {
  const launch = await createLaunch({ reducedMotion: true, nativeAvailable: false })
  launch.update({ fontsSettled: true, ready: true }) // Font error fallback, no custom font.
  launch.layoutSplash()
  launch.loadLogo() // onLoadEnd also fires if the image fails to decode.
  await launch.flush()
  launch.layoutContent()
  assert.equal(launch.animations[0].duration, 0)
  launch.animations[0].complete({ finished: true })
  await launch.flush()
  assert.equal(launch.splash, undefined)
  assert.ok(launch.destination)
})
