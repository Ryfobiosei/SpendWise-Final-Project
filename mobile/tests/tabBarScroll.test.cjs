const assert = require('node:assert/strict')
const test = require('node:test')
const {
  createTabBarScrollState,
  updateTabBarScroll,
} = require('../src/navigation/tabBarScroll.cjs')

const event = (y, height = 2000) => ({
  contentOffset: { y },
  contentSize: { height },
  layoutMeasurement: { height: 700 },
})
const active = (y = 0, compact = false) => ({
  ...createTabBarScrollState(y, compact),
  active: true,
})

test('downward travel compacts the bar, and shorter upward travel expands it', () => {
  let state = active()
  for (const y of [9, 13]) state = updateTabBarScroll(state, event(y))
  assert.equal(state.compact, false)
  state = updateTabBarScroll(state, event(16))
  assert.equal(state.compact, true)
  state = updateTabBarScroll(state, event(13))
  assert.equal(state.compact, true)
  state = updateTabBarScroll(state, event(10))
  assert.equal(state.compact, false)
})

test('small reversals do not flicker between sizes', () => {
  let state = active(100, true)
  for (const y of [102, 100, 102, 101, 104]) state = updateTabBarScroll(state, event(y))
  assert.equal(state.compact, true)
  state = updateTabBarScroll(state, event(97))
  assert.equal(state.compact, false)
})

test('top and bottom bounce are clamped so recoil does not reverse direction', () => {
  let state = active(1290, true)
  for (const y of [1300, 1340, 1310, 1300]) state = updateTabBarScroll(state, event(y))
  assert.equal(state.offsetY, 1300)
  assert.equal(state.compact, true)
  state = updateTabBarScroll(state, event(1290))
  assert.equal(state.compact, false)
  state = updateTabBarScroll(active(10, true), event(-40))
  assert.equal(state.offsetY, 0)
  assert.equal(state.compact, false)
})

test('navigation reset ignores programmatic scrolling until a new user drag', () => {
  let state = createTabBarScrollState()
  for (const y of [900, 500, 100, 0]) state = updateTabBarScroll(state, event(y))
  assert.equal(state.compact, false)
  state = updateTabBarScroll({ ...state, active: true }, event(20))
  assert.equal(state.compact, true)
})

test('short content and returning to the top always restore normal size', () => {
  assert.equal(updateTabBarScroll(active(100, true), event(100, 400)).compact, false)
  assert.equal(updateTabBarScroll(active(30, true), event(8)).compact, false)
})
