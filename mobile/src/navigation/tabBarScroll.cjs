function createTabBarScrollState(offsetY = 0, compact = false) {
  return { offsetY: Math.max(0, offsetY), direction: 0, distance: 0, compact, active: false }
}

function updateTabBarScroll(state, event) {
  const rawY = event.contentOffset?.y
  if (!Number.isFinite(rawY)) return state
  const contentHeight = event.contentSize?.height
  const viewportHeight = event.layoutMeasurement?.height
  const maximum =
    Number.isFinite(contentHeight) && Number.isFinite(viewportHeight)
      ? Math.max(0, contentHeight - viewportHeight)
      : Infinity
  // Ignore overscroll bounce at either end of the page.
  const offsetY = Math.max(0, Math.min(rawY, maximum))
  if (offsetY <= 8) return { ...state, offsetY, direction: 0, distance: 0, compact: false }
  if (!state.active) return { ...state, offsetY }
  const delta = offsetY - state.offsetY
  if (delta === 0) return { ...state, offsetY }
  const direction = delta > 0 ? 1 : -1
  const distance =
    state.direction === direction ? state.distance + Math.abs(delta) : Math.abs(delta)
  // A small threshold avoids flicker from finger jitter; returning upward brings
  // navigation back sooner than downward scrolling compacts it.
  const compact =
    direction > 0 && distance >= 14 ? true : direction < 0 && distance >= 6 ? false : state.compact
  return { ...state, offsetY, direction, distance, compact }
}

module.exports = { createTabBarScrollState, updateTabBarScroll }
