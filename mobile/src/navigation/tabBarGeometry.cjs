const clamp = (value, minimum, maximum) =>
  Math.max(minimum, Math.min(value, Math.max(minimum, maximum)))

function tabIndexAtOffset(offset, itemWidth, count) {
  if (itemWidth <= 0 || count <= 0) return 0
  return clamp(Math.round(offset / itemWidth), 0, count - 1)
}

// The selector can follow the finger just beyond its end slots, with increasing
// resistance. The icons themselves never move or receive an overscroll offset.
function rubberBandOffset(offset, itemWidth, count) {
  const maximum = Math.max(0, count - 1) * Math.max(0, itemWidth)
  const boundary = clamp(offset, 0, maximum)
  const overflow = offset - boundary
  const limit = Math.min(18, Math.max(0, itemWidth) * 0.24)
  if (!overflow || !limit) return boundary
  return (
    boundary + (Math.sign(overflow) * limit * Math.abs(overflow)) / (limit + Math.abs(overflow))
  )
}

function selectorOffsetForTouch(touchX, itemWidth, count) {
  return rubberBandOffset(touchX - itemWidth / 2, itemWidth, count)
}

module.exports = { clamp, tabIndexAtOffset, rubberBandOffset, selectorOffsetForTouch }
