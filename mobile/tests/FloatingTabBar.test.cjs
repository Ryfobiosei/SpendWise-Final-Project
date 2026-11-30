const assert = require('node:assert/strict')
const path = require('node:path')
const vm = require('node:vm')
const { createRequire } = require('node:module')
const { test } = require('node:test')

const mobileRoot = path.resolve(__dirname, '..')
const mobileRequire = createRequire(path.join(mobileRoot, 'package.json'))
const babel = mobileRequire('@babel/core')
const realReact = mobileRequire('react')
const filename = path.resolve(__dirname, '../src/navigation/FloatingTabBar.js')
const { code } = babel.transformFileSync(filename, {
  presets: [mobileRequire.resolve('babel-preset-expo')],
})
const TABS = ['Overview', 'Activity', 'Budgets', 'Insights', 'More']

// The production responder callbacks execute with persistent hook state, native
// row measurements, and inert host views. No alternative gesture math is mocked.
async function createDock({
  tab = 'Overview',
  viewportWidth = 350,
  origin = 23,
  reducedMotion = false,
  compact = false,
} = {}) {
  const slots = []
  const effects = []
  const layoutEffects = []
  const navigation = []
  let cursor = 0
  let tree
  let currentTab = tab
  let currentCompact = compact
  let renderedScale = 1
  let rowX = origin
  let measured = 0
  let deferSprings = false
  const animations = []
  const sameDependencies = (previous, next) =>
    previous &&
    next &&
    previous.length === next.length &&
    previous.every((value, index) => Object.is(value, next[index]))
  const hooks = {
    ...realReact,
    useState(initializer) {
      const position = cursor++
      if (!slots[position])
        slots[position] = { value: typeof initializer === 'function' ? initializer() : initializer }
      return [
        slots[position].value,
        (value) => {
          slots[position].value = typeof value === 'function' ? value(slots[position].value) : value
        },
      ]
    },
    useRef(initialValue) {
      const position = cursor++
      if (!slots[position]) slots[position] = { current: initialValue }
      return slots[position]
    },
    useMemo(factory, dependencies) {
      const position = cursor++
      if (!slots[position] || !sameDependencies(slots[position].dependencies, dependencies))
        slots[position] = { value: factory(), dependencies }
      return slots[position].value
    },
    useCallback(callback, dependencies) {
      return hooks.useMemo(() => callback, dependencies)
    },
  }
  const registerEffect = (queue) => (callback, dependencies) => {
    const position = cursor++
    if (!slots[position] || !sameDependencies(slots[position].dependencies, dependencies)) {
      const previous = slots[position]
      slots[position] = { dependencies, cleanup: previous?.cleanup }
      queue.push(() => {
        slots[position].cleanup?.()
        slots[position].cleanup = callback()
      })
    }
  }
  hooks.useEffect = registerEffect(effects)
  hooks.useLayoutEffect = registerEffect(layoutEffects)
  class AnimatedValue {
    constructor(value) {
      this._value = value
      this.tracking = null
    }
    get value() {
      return this.tracking ? this.tracking.value : this._value
    }
    setValue(value) {
      this.tracking = null
      this._value = value
    }
    stopAnimation() {
      this._value = this.value
      this.tracking = null
    }
    interpolate(configuration) {
      return { parent: this, configuration }
    }
  }
  const operation = (left, right) => ({
    left,
    right,
    interpolate: (configuration) => ({ left, right, configuration }),
  })
  const native = {
    AccessibilityInfo: {
      isReduceMotionEnabled: async () => reducedMotion,
      addEventListener: () => ({ remove() {} }),
    },
    Animated: {
      Value: AnimatedValue,
      View: 'AnimatedView',
      add: operation,
      subtract: operation,
      spring: (value, configuration) => ({
        start: () => {
          animations.push({ value, configuration })
          if (deferSprings) return
          if (configuration.toValue instanceof AnimatedValue) value.tracking = configuration.toValue
          else value.setValue(configuration.toValue)
        },
      }),
    },
    PanResponder: { create: (handlers) => ({ panHandlers: handlers }) },
    Platform: { OS: 'ios' },
    StyleSheet: {
      hairlineWidth: 0.5,
      absoluteFill: { position: 'absolute', top: 0, left: 0, bottom: 0, right: 0 },
      create: (styles) => styles,
    },
    Pressable: 'Pressable',
    SafeAreaView: 'SafeAreaView',
    View: 'View',
  }
  const module = { exports: {} }
  vm.runInNewContext(
    code,
    {
      module,
      exports: module.exports,
      require(name) {
        if (name === 'react') return hooks
        if (name === 'react-native') return native
        if (name === '../components/ui/GlassSurface')
          return { __esModule: true, default: 'GlassSurface' }
        if (name === '../components/ui/icons/Icon') return { __esModule: true, default: 'Icon' }
        if (name === './tabBarGeometry.cjs') return require('../src/navigation/tabBarGeometry.cjs')
        return mobileRequire(name)
      },
      process,
    },
    { filename },
  )
  const component = module.exports.default
  const nodes = (element = tree) => {
    if (!element || typeof element !== 'object') return []
    return [
      element,
      ...realReact.Children.toArray(element.props?.children).flatMap((child) => nodes(child)),
    ]
  }
  const row = () => nodes().find((element) => element.props.accessibilityRole === 'tablist')
  const lens = () =>
    nodes().find(
      (element) =>
        element.type === 'AnimatedView' && element.props.style[1]?.transform?.[0]?.translateX,
    )
  const render = () => {
    cursor = 0
    tree = component({
      tabs: TABS,
      tab: currentTab,
      compact: currentCompact,
      theme: 'light',
      onNavigate: (name) => {
        navigation.push(name)
        currentTab = name
      },
      colors: { green: '#176b50', muted: '#65736b' },
    })
    row().props.ref.current = {
      measureInWindow: (callback) => {
        measured += 1
        callback(rowX, 0, viewportWidth * renderedScale, 54 * renderedScale)
      },
    }
    nodes().find((element) => element.props.testID === 'tab-bar-material-row').props.ref.current =
      row().props.ref.current
    while (layoutEffects.length) layoutEffects.shift()()
    while (effects.length) effects.shift()()
    return tree
  }
  render()
  row().props.onLayout({ nativeEvent: { layout: { width: viewportWidth } } })
  render()
  await Promise.resolve()
  render()
  return {
    navigation,
    render,
    animations,
    get nodes() {
      return nodes()
    },
    get responder() {
      return row().props
    },
    get tabs() {
      return nodes().filter((element) => element.props.accessibilityRole === 'tab')
    },
    get icons() {
      return nodes().filter((element) => element.type === 'Icon')
    },
    get lensPosition() {
      return lens().props.style[1].transform[0].translateX.value
    },
    get positionValue() {
      return lens().props.style[1].transform[0].translateX
    },
    get lensWidth() {
      return lens().props.style[1].width
    },
    get held() {
      return lens().props.style[1].transform[1].translateY.parent.value
    },
    get measurements() {
      return measured
    },
    get compactProgress() {
      return nodes().find((element) => element.props.testID === 'floating-tab-bar').props.style[1]
        .transform[1].scale.parent.value
    },
    setCompact(value) {
      currentCompact = value
      render()
    },
    visualScale(value) {
      renderedScale = value
    },
    deferSprings() {
      deferSprings = true
    },
    resize(value) {
      viewportWidth = value
      row().props.onLayout({ nativeEvent: { layout: { width: value } } })
      render()
    },
    shiftOrigin(value) {
      rowX = value
    },
    begin(localX, childLocationX = 2) {
      const event = {
        nativeEvent: { pageX: rowX + localX * renderedScale, locationX: childLocationX },
      }
      assert.equal(row().props.onStartShouldSetPanResponderCapture(event), false)
      row().props.onPanResponderGrant(event, { x0: rowX + localX * renderedScale, dx: 0 })
    },
  }
}

test('all five icons stay fixed and only the glass selector moves continuously during a drag', async () => {
  const dock = await createDock()
  assert.equal(dock.tabs.length, 5)
  assert.ok(dock.tabs.every((element) => element.props.style[1].width >= 44))
  assert.ok(dock.nodes.every((element) => !String(element.type).includes('ScrollView')))
  const iconStates = dock.icons.map((element) => ({
    name: element.props.name,
    color: element.props.color,
    active: element.props.active,
  }))
  dock.begin(35)
  dock.responder.onPanResponderMove(null, { dx: 98 })
  assert.equal(dock.lensPosition, 98)
  assert.deepEqual(dock.navigation, [])
  dock.render()
  assert.deepEqual(
    dock.icons.map((element) => ({
      name: element.props.name,
      color: element.props.color,
      active: element.props.active,
    })),
    iconStates,
  )
  dock.responder.onPanResponderRelease(null, { dx: 98 })
  assert.deepEqual(dock.navigation, ['Activity'])
  assert.equal(dock.lensPosition, 70)
  dock.render()
  assert.equal(dock.icons.find((element) => element.props.name === 'Activity').props.active, true)
})

test('dragging can start on an inactive slot and uses global coordinates instead of child locationX', async () => {
  const dock = await createDock({ origin: 123 })
  dock.shiftOrigin(167)
  const measurements = dock.measurements
  dock.begin(245, 3)
  assert.equal(dock.measurements, measurements + 1)
  assert.equal(dock.lensPosition, 210)
  dock.responder.onPanResponderMove(null, { dx: -70 })
  assert.equal(dock.lensPosition, 140)
  assert.deepEqual(dock.navigation, [])
  dock.responder.onPanResponderRelease(null, { dx: -70 })
  assert.deepEqual(dock.navigation, ['Budgets'])
  dock.responder.onPanResponderRelease(null, { dx: -70 })
  assert.equal(dock.navigation.length, 1)
})

test('small movements and vertical swipes do not capture ordinary tab taps', async () => {
  const dock = await createDock()
  assert.equal(dock.responder.onStartShouldSetPanResponder(), false)
  assert.equal(dock.responder.onMoveShouldSetPanResponderCapture(null, { dx: 5, dy: 0 }), false)
  assert.equal(dock.responder.onMoveShouldSetPanResponderCapture(null, { dx: 8, dy: 20 }), false)
  assert.equal(dock.responder.onMoveShouldSetPanResponderCapture(null, { dx: 9, dy: 2 }), true)
  dock.tabs[3].props.onPress()
  assert.deepEqual(dock.navigation, ['Insights'])
  assert.equal(dock.lensPosition, 210)
})

test('cancelling a drag restores the current page and selector without navigation', async () => {
  const dock = await createDock({ tab: 'Activity' })
  dock.begin(245)
  dock.responder.onPanResponderMove(null, { dx: 70 })
  assert.equal(dock.lensPosition, 280)
  dock.responder.onPanResponderTerminate()
  assert.deepEqual(dock.navigation, [])
  assert.equal(dock.lensPosition, 70)
  assert.equal(dock.held, 0)
})

test('holding enlarges the selector in both axes, and selected tab taps reselect once', async () => {
  const dock = await createDock({ tab: 'Budgets' })
  dock.tabs[2].props.onPressIn()
  assert.equal(dock.held, 1)
  dock.tabs[2].props.onPressOut()
  dock.tabs[2].props.onPress()
  assert.deepEqual(dock.navigation, ['Budgets'])
  assert.equal(dock.lensPosition, 140)
  assert.equal(dock.held, 0)
})

test('resizing preserves five visible slots and cancels an in-flight drag safely', async () => {
  const dock = await createDock({ tab: 'Insights' })
  assert.equal(dock.lensPosition, 210)
  dock.begin(245)
  dock.responder.onPanResponderMove(null, { dx: 50 })
  dock.resize(500)
  assert.equal(dock.lensWidth, 100)
  assert.equal(dock.lensPosition, 300)
  dock.responder.onPanResponderRelease(null, { dx: 50 })
  assert.deepEqual(dock.navigation, [])
  assert.equal(dock.tabs.length, 5)
})

test('end drags rubber-band gently then snap to bounded first or last tabs', async () => {
  const dock = await createDock()
  dock.begin(35)
  dock.responder.onPanResponderMove(null, { dx: -1000 })
  assert.ok(dock.lensPosition < 0 && dock.lensPosition > -18)
  dock.responder.onPanResponderRelease(null, { dx: -1000 })
  assert.equal(dock.lensPosition, 0)
  dock.begin(35)
  dock.responder.onPanResponderMove(null, { dx: 1000 })
  assert.ok(dock.lensPosition > 280 && dock.lensPosition < 298)
  dock.responder.onPanResponderRelease(null, { dx: 1000 })
  assert.equal(dock.lensPosition, 280)
  assert.deepEqual(dock.navigation, ['Overview', 'More'])
})

test('Reduce Motion disables held growth while retaining drag selection', async () => {
  const dock = await createDock({ reducedMotion: true })
  dock.begin(35)
  assert.equal(dock.held, 0)
  dock.responder.onPanResponderMove(null, { dx: 140 })
  assert.equal(dock.lensPosition, 140)
  dock.responder.onPanResponderRelease(null, { dx: 140 })
  assert.deepEqual(dock.navigation, ['Budgets'])
})

test('fast drags and direction reversals follow the finger even when animation frames are delayed', async () => {
  const dock = await createDock()
  dock.deferSprings()
  const before = dock.animations.length
  dock.begin(35)
  const count = dock.animations.length
  for (const dx of [10, 30, 100, 145, 85, 40, 70]) {
    dock.responder.onPanResponderMove(null, { dx })
    assert.equal(
      dock.lensPosition,
      dx,
      'The selector must update synchronously, without waiting for a spring frame',
    )
  }
  assert.equal(dock.animations.length, count)
  assert.ok(dock.animations.slice(before).every(({ value }) => value !== dock.positionValue))
  dock.responder.onPanResponderRelease(null, { dx: 70 })
  assert.deepEqual(dock.navigation, ['Activity'])
  const settling = dock.animations.at(-1)
  assert.equal(settling.value, dock.positionValue)
  assert.equal(settling.configuration.toValue, 70)
  assert.equal(settling.configuration.useNativeDriver, true)
})

test('committing a tapped page preserves the running spring and rapid taps end at the latest tab', async () => {
  const dock = await createDock()
  dock.tabs[1].props.onPress()
  dock.tabs[4].props.onPress()
  const count = dock.animations.length
  dock.render()
  assert.equal(
    dock.animations.length,
    count,
    'The parent page update must not restart the selector spring',
  )
  assert.equal(dock.lensPosition, 280)
  assert.equal(dock.tabs[4].props.accessibilityState.selected, true)
  assert.deepEqual(dock.navigation, ['Activity', 'More'])
})

test('scroll compaction changes size without moving the selected slot and restores normally', async () => {
  const dock = await createDock({ tab: 'Budgets' })
  assert.equal(dock.compactProgress, 0)
  dock.setCompact(true)
  assert.equal(dock.compactProgress, 1)
  assert.equal(dock.lensPosition, 140)
  assert.equal(dock.tabs.length, 5)
  dock.setCompact(false)
  assert.equal(dock.compactProgress, 0)
  assert.equal(dock.lensPosition, 140)
})

test('a visually shrunken bar maps screen coordinates back to the correct drag target', async () => {
  const dock = await createDock({ compact: true })
  dock.visualScale(0.84)
  dock.begin(35)
  dock.responder.onPanResponderMove(null, { dx: 140 * 0.84 })
  assert.ok(Math.abs(dock.lensPosition - 140) < 0.001)
  dock.responder.onPanResponderRelease(null, { dx: 140 * 0.84 })
  assert.deepEqual(dock.navigation, ['Budgets'])
  assert.equal(dock.lensPosition, 140)
})

test('Reduce Motion applies compact size without springing', async () => {
  const dock = await createDock({ reducedMotion: true })
  const count = dock.animations.length
  dock.setCompact(true)
  assert.equal(dock.compactProgress, 1)
  assert.equal(dock.animations.length, count)
})

test('compact icons stay full-size outside the scaled glass and retain usable touch targets', async () => {
  const dock = await createDock({ compact: true, viewportWidth: 276 })
  const flatten = (style) =>
    Array.isArray(style) ? Object.assign({}, ...style.map(flatten)) : style || {}
  const visit = (element, ancestors = []) => {
    if (!element || typeof element !== 'object') return
    if (element.type === 'Icon') {
      assert.equal(element.props.size, 25)
      assert.ok(ancestors.some((element) => element.props.testID === 'tab-bar-icons'))
      assert.ok(
        !ancestors.some((element) => element.props.testID === 'floating-tab-bar'),
        'The icon must be above the scaled glass, not inside it',
      )
      for (const ancestor of ancestors) {
        const transforms = flatten(ancestor.props.style).transform || []
        assert.ok(
          transforms.every(
            (transform) =>
              !('scale' in transform || 'scaleX' in transform || 'scaleY' in transform),
          ),
          'Icons must never inherit a raster scaling transform',
        )
      }
    }
    for (const child of realReact.Children.toArray(element.props?.children))
      visit(child, [...ancestors, element])
  }
  visit(dock.nodes[0])
  assert.ok(dock.tabs.every((element) => element.props.style[1].width >= 44))
})

test('off-centre grabs keep the selected lens under its original grab point', async () => {
  for (const start of [141, 155, 199, 209]) {
    const dock = await createDock({ tab: 'Budgets' })
    dock.begin(start)
    assert.equal(dock.lensPosition, 140, 'Acquiring the responder must not recenter the lens')
    dock.responder.onPanResponderMove(null, { dx: 12 })
    assert.equal(dock.lensPosition, 152)
    dock.responder.onPanResponderMove(null, { dx: -20 })
    assert.equal(dock.lensPosition, 120)
    dock.responder.onPanResponderRelease(null, { dx: -70 })
    assert.deepEqual(dock.navigation, ['Activity'])
    assert.equal(dock.lensPosition, 70)
  }
})

test('off-centre grabs preserve their offset on the compact glass bar', async () => {
  const dock = await createDock({ tab: 'More', compact: true })
  dock.visualScale(0.84)
  dock.begin(335)
  assert.equal(dock.lensPosition, 280)
  dock.responder.onPanResponderMove(null, { dx: -70 * 0.84 })
  assert.equal(dock.lensPosition, 210)
  dock.responder.onPanResponderRelease(null, { dx: -70 * 0.84 })
  assert.deepEqual(dock.navigation, ['Insights'])
})
