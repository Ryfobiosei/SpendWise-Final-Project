const assert = require('node:assert/strict')
const test = require('node:test')
const {
  tabIndexAtOffset,
  rubberBandOffset,
  selectorOffsetForTouch,
} = require('../src/navigation/tabBarGeometry.cjs')

test('the selector follows a touch continuously between fixed icon centers', () => {
  assert.equal(selectorOffsetForTouch(35, 70, 5), 0)
  assert.equal(selectorOffsetForTouch(105, 70, 5), 70)
  assert.equal(selectorOffsetForTouch(133, 70, 5), 98)
  assert.equal(selectorOffsetForTouch(315, 70, 5), 280)
})

test('rubber banding allows small end overshoot while increasing resistance', () => {
  const nearLeft = rubberBandOffset(-10, 70, 5)
  const farLeft = rubberBandOffset(-1000, 70, 5)
  assert.ok(nearLeft < 0 && nearLeft > -10)
  assert.ok(farLeft < nearLeft && farLeft > -18)
  assert.ok(rubberBandOffset(1000, 70, 5) > 280)
  assert.ok(rubberBandOffset(1000, 70, 5) < 298)
  assert.equal(rubberBandOffset(140, 70, 5), 140)
})

test('release snaps to the nearest fixed slot with first and last bounds', () => {
  assert.equal(tabIndexAtOffset(104, 70, 5), 1)
  assert.equal(tabIndexAtOffset(105, 70, 5), 2)
  assert.equal(tabIndexAtOffset(-18, 70, 5), 0)
  assert.equal(tabIndexAtOffset(298, 70, 5), 4)
  assert.equal(tabIndexAtOffset(100, 0, 0), 0)
})

test('resizing changes slot coordinates without introducing scrolling', () => {
  assert.equal(selectorOffsetForTouch(175, 70, 5), 140)
  assert.equal(selectorOffsetForTouch(250, 100, 5), 200)
  assert.equal(tabIndexAtOffset(200, 100, 5), 2)
  assert.equal(rubberBandOffset(10, 0, 0), 0)
})
