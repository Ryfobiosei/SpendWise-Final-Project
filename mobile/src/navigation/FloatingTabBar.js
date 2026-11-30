import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  PanResponder,
  Platform,
  Pressable,
  SafeAreaView,
  StyleSheet,
  View,
} from 'react-native'
import GlassSurface from '../components/ui/GlassSurface'
import Icon from '../components/ui/icons/Icon'
import { selectorOffsetForTouch, tabIndexAtOffset } from './tabBarGeometry.cjs'

const COMPACT_SCALE = 0.84

function useReducedMotion() {
  const [reduced, setReduced] = useState(() =>
    Platform.OS === 'web' && typeof globalThis.matchMedia === 'function'
      ? globalThis.matchMedia('(prefers-reduced-motion: reduce)').matches
      : true,
  )
  useEffect(() => {
    let mounted = true
    if (Platform.OS === 'web' && typeof globalThis.matchMedia === 'function') {
      const preference = globalThis.matchMedia('(prefers-reduced-motion: reduce)')
      const changed = (event) => setReduced(event.matches)
      preference.addEventListener?.('change', changed)
      return () => preference.removeEventListener?.('change', changed)
    }
    if (typeof AccessibilityInfo.isReduceMotionEnabled === 'function') {
      AccessibilityInfo.isReduceMotionEnabled()
        .then((value) => {
          if (mounted) setReduced(value)
        })
        .catch(() => {})
    }
    const subscription = AccessibilityInfo.addEventListener?.('reduceMotionChanged', setReduced)
    return () => {
      mounted = false
      subscription?.remove?.()
    }
  }, [])
  return reduced
}

export default function FloatingTabBar({
  tabs,
  tab,
  compact = false,
  theme = 'light',
  onNavigate,
  colors,
}) {
  const [width, setWidth] = useState(0)
  const [selectionX] = useState(() => new Animated.Value(0))
  const [destinationX] = useState(() => new Animated.Value(0))
  const [flow] = useState(() => new Animated.Value(0))
  const [held] = useState(() => new Animated.Value(0))
  const [collapse] = useState(() => new Animated.Value(compact ? 1 : 0))
  const reduceMotion = useReducedMotion()
  const rowRef = useRef(null)
  const materialRowRef = useRef(null)
  const rowOrigin = useRef(null)
  const rowScale = useRef(1)
  const touchStart = useRef(null)
  const drag = useRef({ active: false, startPointer: 0, offset: 0 })
  const lastSettlement = useRef(null)
  const current = useRef({})
  const count = tabs.length
  const selectedIndex = Math.max(0, tabs.indexOf(tab))
  const itemWidth = width / Math.max(1, count)
  const dark = theme === 'dark'
  const palette = colors || {
    green: dark ? '#8bd3aa' : '#176b50',
    muted: dark ? '#99aaa1' : '#65736b',
  }
  const inactiveIconColor = dark ? '#d0dfd5' : '#3a5145'

  useLayoutEffect(() => {
    current.current = { tabs, selectedIndex, itemWidth, reduceMotion, onNavigate }
  }, [tabs, selectedIndex, itemWidth, reduceMotion, onNavigate])

  useEffect(() => {
    collapse.stopAnimation()
    if (reduceMotion) {
      collapse.setValue(compact ? 1 : 0)
      return
    }
    Animated.spring(collapse, {
      toValue: compact ? 1 : 0,
      stiffness: 230,
      damping: 24,
      mass: 1,
      useNativeDriver: true,
      isInteraction: false,
    }).start()
  }, [collapse, compact, reduceMotion])

  const measureRow = useCallback((layoutWidth) => {
    materialRowRef.current?.measureInWindow?.((x, _y, renderedWidth) => {
      rowOrigin.current = x
      rowScale.current = layoutWidth > 0 && renderedWidth > 0 ? renderedWidth / layoutWidth : 1
    })
  }, [])

  const animateHeld = useCallback(
    (pressed) => {
      held.stopAnimation()
      if (current.current.reduceMotion) return held.setValue(0)
      Animated.spring(held, {
        toValue: pressed ? 1 : 0,
        stiffness: pressed ? 430 : 250,
        damping: pressed ? 25 : 20,
        mass: 0.8,
        useNativeDriver: true,
        isInteraction: false,
      }).start()
    },
    [held],
  )

  const settleLens = useCallback(
    (index, immediate = false) => {
      const state = current.current
      selectionX.stopAnimation()
      const target = index * state.itemWidth
      destinationX.setValue(target)
      lastSettlement.current = {
        index,
        itemWidth: state.itemWidth,
        reduceMotion: state.reduceMotion,
      }
      if (immediate || state.reduceMotion) return selectionX.setValue(target)
      Animated.spring(selectionX, {
        toValue: target,
        stiffness: 310,
        damping: 30,
        overshootClamping: true,
        mass: 0.85,
        restDisplacementThreshold: 0.1,
        restSpeedThreshold: 0.1,
        useNativeDriver: true,
        isInteraction: false,
      }).start()
    },
    [destinationX, selectionX],
  )

  useEffect(() => {
    const previous = lastSettlement.current
    const resized = previous?.itemWidth !== itemWidth
    // A press/release already starts the spring. Let that motion finish when the
    // parent commits the new page instead of stopping and restarting it.
    if (resized || previous?.index !== selectedIndex || previous?.reduceMotion !== reduceMotion) {
      drag.current.active = false
      flow.stopAnimation()
      flow.setValue(0)
      animateHeld(false)
      settleLens(selectedIndex, resized)
    }
  }, [selectedIndex, itemWidth, reduceMotion, animateHeld, flow, settleLens])

  const moveLens = useCallback(
    (distance) => {
      if (!drag.current.active) return
      const state = current.current
      const offset = selectorOffsetForTouch(
        drag.current.startPointer + distance / drag.current.scale,
        state.itemWidth,
        state.tabs.length,
      )
      // Deform the material in the travel direction without delaying finger tracking.
      const travel = offset - drag.current.offset
      if (travel !== 0)
        flow.setValue(
          state.reduceMotion
            ? 0
            : Math.max(-1, Math.min(1, (travel / Math.max(1, state.itemWidth)) * 3)),
        )
      drag.current.offset = offset
      destinationX.setValue(offset)
      // Finger tracking must be immediate. A spring here trails each new target
      // and makes fast drags/reversals feel delayed; spring only after release.
      selectionX.setValue(offset)
    },
    [destinationX, flow, selectionX],
  )

  const finishDrag = useCallback(
    (cancelled) => {
      if (!drag.current.active) return
      const state = current.current
      const index = cancelled
        ? state.selectedIndex
        : tabIndexAtOffset(drag.current.offset, state.itemWidth, state.tabs.length)
      drag.current.active = false
      animateHeld(false)
      flow.stopAnimation()
      if (state.reduceMotion) flow.setValue(0)
      else
        Animated.spring(flow, {
          toValue: 0,
          stiffness: 240,
          damping: 20,
          mass: 0.7,
          useNativeDriver: true,
          isInteraction: false,
        }).start()
      settleLens(index)
      if (!cancelled) state.onNavigate(state.tabs[index])
    },
    [animateHeld, flow, settleLens],
  )

  // A horizontal move anywhere in the row captures the selector. Children keep
  // ordinary taps; dragging changes only the lens until the finger is released.
  const responder = useMemo(
    () =>
      PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onStartShouldSetPanResponderCapture: (event) => {
          touchStart.current = event.nativeEvent.pageX
          measureRow(current.current.itemWidth * current.current.tabs.length)
          return false
        },
        onMoveShouldSetPanResponderCapture: (_event, gesture) =>
          Math.abs(gesture.dx) > 6 && Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.15,
        onPanResponderGrant: (_event, gesture) => {
          const state = current.current
          const start = Number.isFinite(gesture.x0) ? gesture.x0 : touchStart.current
          const startPointer =
            rowOrigin.current !== null && Number.isFinite(start)
              ? (start - rowOrigin.current) / rowScale.current
              : (state.selectedIndex + 0.5) * state.itemWidth
          // Keep the original grab point when touching the selected capsule.
          // Centering it under an off-centre finger causes a visible jump as
          // soon as the horizontal responder takes over from the tab button.
          const selectedLeft = state.selectedIndex * state.itemWidth
          const grabbedSelection =
            startPointer >= selectedLeft && startPointer <= selectedLeft + state.itemWidth
          drag.current = {
            active: true,
            startPointer: grabbedSelection ? selectedLeft + state.itemWidth / 2 : startPointer,
            scale: rowScale.current,
            offset: state.selectedIndex * state.itemWidth,
          }
          selectionX.stopAnimation()
          flow.stopAnimation()
          flow.setValue(0)
          animateHeld(true)
          moveLens(Number.isFinite(gesture.dx) ? gesture.dx : 0)
        },
        onPanResponderMove: (_event, gesture) => moveLens(gesture.dx),
        onPanResponderRelease: (_event, gesture) => {
          if (Number.isFinite(gesture.dx)) moveLens(gesture.dx)
          finishDrag(false)
        },
        onPanResponderTerminate: () => finishDrag(true),
        onPanResponderTerminationRequest: () => !drag.current.active,
        onShouldBlockNativeResponder: () => true,
      }),
    [animateHeld, finishDrag, flow, measureRow, moveLens, selectionX],
  )

  const liquid = useMemo(() => {
    const span = Math.max(itemWidth, 1)
    const distance = Animated.add(
      Animated.subtract(destinationX, selectionX),
      flow.interpolate({
        inputRange: [-1, 0, 1],
        outputRange: [-span, 0, span],
        extrapolate: 'clamp',
      }),
    )
    const range = [-span * 2, -span, 0, span, span * 2]
    return {
      scaleX: Animated.add(
        held.interpolate({ inputRange: [0, 1], outputRange: [1, 1.1], extrapolate: 'clamp' }),
        distance.interpolate({
          inputRange: range,
          outputRange: [0.28, 0.18, 0, 0.18, 0.28],
          extrapolate: 'clamp',
        }),
      ),
      scaleY: Animated.add(
        held.interpolate({ inputRange: [0, 1], outputRange: [1, 1.08], extrapolate: 'clamp' }),
        distance.interpolate({
          inputRange: range,
          outputRange: [-0.1, -0.06, 0, -0.06, -0.1],
          extrapolate: 'clamp',
        }),
      ),
      reflectionX: distance.interpolate({
        inputRange: [-span * 2, 0, span * 2],
        outputRange: [-14, 0, 14],
        extrapolate: 'clamp',
      }),
    }
  }, [destinationX, flow, held, itemWidth, selectionX])

  if (!count) return null
  return (
    <SafeAreaView pointerEvents="box-none" style={styles.safe}>
      <View pointerEvents="box-none" style={styles.inset}>
        <View pointerEvents="box-none" style={styles.frame}>
          <Animated.View
            pointerEvents="none"
            testID="floating-tab-bar"
            style={[
              styles.compactFrame,
              {
                transform: [
                  {
                    translateY: collapse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, 4],
                      extrapolate: 'clamp',
                    }),
                  },
                  {
                    scale: collapse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [1, COMPACT_SCALE],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              },
            ]}
          >
            <Animated.View
              style={[
                styles.dock,
                {
                  backgroundColor: dark ? 'rgba(23,39,31,0.08)' : 'rgba(215,229,220,0.10)',
                  borderColor: dark ? 'rgba(229,255,240,0.20)' : 'rgba(50,87,65,0.16)',
                  shadowOpacity: 0,
                },
              ]}
            >
              <GlassSurface
                pointerEvents="none"
                variant="dock"
                effectStyle="clear"
                colorScheme={theme}
                intensity={24}
                style={styles.dockMaterial}
              >
                <View
                  pointerEvents="none"
                  style={[
                    styles.dockTint,
                    {
                      backgroundColor: dark ? 'rgba(255,255,255,0.015)' : 'rgba(223,237,229,0.06)',
                    },
                  ]}
                />
              </GlassSurface>
              <View
                ref={materialRowRef}
                testID="tab-bar-material-row"
                collapsable={false}
                style={styles.row}
              >
                <Animated.View
                  pointerEvents="none"
                  accessible={false}
                  style={[
                    styles.lens,
                    {
                      width: itemWidth,
                      opacity: width ? 1 : 0,
                      transform: [
                        { translateX: selectionX },
                        {
                          translateY: held.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0, -3],
                            extrapolate: 'clamp',
                          }),
                        },
                        { scaleX: liquid.scaleX },
                        { scaleY: liquid.scaleY },
                      ],
                    },
                  ]}
                >
                  <GlassSurface
                    pointerEvents="none"
                    variant="lens"
                    effectStyle="clear"
                    colorScheme={theme}
                    intensity={32}
                    style={styles.lensMaterial}
                  >
                    <View
                      pointerEvents="none"
                      style={[
                        styles.lensTint,
                        {
                          backgroundColor: dark
                            ? 'rgba(255,255,255,0.045)'
                            : 'rgba(255,255,255,0.10)',
                          borderColor: dark ? 'rgba(255,255,255,0.22)' : 'rgba(23,107,80,0.13)',
                        },
                      ]}
                    />
                    <Animated.View
                      style={[
                        styles.refraction,
                        {
                          opacity: held.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.15, 0.4],
                            extrapolate: 'clamp',
                          }),
                          transform: [{ translateX: liquid.reflectionX }, { rotate: '-28deg' }],
                        },
                      ]}
                    />
                    <Animated.View
                      style={[
                        styles.reflection,
                        {
                          opacity: held.interpolate({
                            inputRange: [0, 1],
                            outputRange: [0.45, 0.9],
                            extrapolate: 'clamp',
                          }),
                          transform: [{ translateX: liquid.reflectionX }],
                        },
                      ]}
                    />
                  </GlassSurface>
                </Animated.View>
              </View>
            </Animated.View>
          </Animated.View>
          {/* Keep foreground icons outside every scaled/blurred glass layer. Their
          positions follow the compact capsule, but their pixels stay full-size. */}
          <Animated.View
            {...responder.panHandlers}
            ref={rowRef}
            testID="tab-bar-icons"
            accessibilityRole="tablist"
            style={[
              styles.row,
              {
                transform: [
                  {
                    translateY: collapse.interpolate({
                      inputRange: [0, 1],
                      outputRange: [0, 4],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              },
            ]}
            onLayout={(event) => {
              setWidth(event.nativeEvent.layout.width)
              measureRow(event.nativeEvent.layout.width)
            }}
          >
            {tabs.map((name, index) => (
              <Animated.View
                key={name}
                style={[
                  styles.tab,
                  {
                    transform: [
                      {
                        translateX: collapse.interpolate({
                          inputRange: [0, 1],
                          outputRange: [
                            0,
                            (width / 2 - (index + 0.5) * itemWidth) * (1 - COMPACT_SCALE),
                          ],
                          extrapolate: 'clamp',
                        }),
                      },
                    ],
                  },
                ]}
              >
                <Pressable
                  accessibilityRole="tab"
                  accessibilityLabel={name}
                  accessibilityHint="Double tap to open. Slide across the bar to move the glass selector, then release to open a tab."
                  accessibilityState={{ selected: selectedIndex === index }}
                  aria-selected={selectedIndex === index}
                  style={[
                    styles.hitTarget,
                    { width: Math.max(44, itemWidth * (compact ? COMPACT_SCALE : 1)) },
                  ]}
                  onPressIn={() => animateHeld(true)}
                  onPressOut={() => {
                    if (!drag.current.active) animateHeld(false)
                  }}
                  onPress={() => {
                    flow.stopAnimation()
                    flow.setValue(0)
                    // Even a short tap gets a visible soft compression and release.
                    if (!current.current.reduceMotion) held.setValue(0.7)
                    animateHeld(false)
                    settleLens(index)
                    onNavigate(name)
                  }}
                >
                  <Animated.View
                    pointerEvents="none"
                    style={
                      reduceMotion
                        ? undefined
                        : {
                            transform: [
                              {
                                translateY: selectionX.interpolate({
                                  inputRange: [
                                    (index - 1) * Math.max(itemWidth, 1),
                                    index * Math.max(itemWidth, 1),
                                    (index + 1) * Math.max(itemWidth, 1),
                                  ],
                                  outputRange: [0, -2, 0],
                                  extrapolate: 'clamp',
                                }),
                              },
                            ],
                          }
                    }
                  >
                    <Icon
                      name={name}
                      size={25}
                      color={selectedIndex === index ? palette.green : inactiveIconColor}
                      strokeWidth={2}
                      active={selectedIndex === index}
                    />
                  </Animated.View>
                </Pressable>
              </Animated.View>
            ))}
          </Animated.View>
        </View>
      </View>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: {
    position: 'absolute',
    bottom: 0,
    left: 0,
    right: 0,
    alignItems: 'center',
    backgroundColor: 'transparent',
  },
  inset: {
    width: '100%',
    maxWidth: 520,
    paddingHorizontal: 16,
    paddingBottom: Platform.OS === 'android' ? 24 : 10,
  },
  frame: { width: '100%', height: 68 },
  compactFrame: {
    width: '100%',
    alignSelf: 'center',
    height: 68,
    borderRadius: 34,
    // The lens grows slightly while held; do not cut off its end caps.
    overflow: 'visible',
  },
  dock: { width: '100%', height: 68, borderRadius: 34, borderWidth: 0, elevation: 0 },
  // A measured, in-flow material keeps the full capsule visible on native glass.
  // The gesture row and movable selector remain independent layers above it.
  dockMaterial: { width: '100%', height: 68, borderRadius: 34, borderWidth: 0 },
  dockTint: { position: 'absolute', top: 0, right: 0, bottom: 0, left: 0, borderRadius: 33 },
  row: {
    position: 'absolute',
    left: 6,
    right: 6,
    top: 6,
    height: 54,
    flexDirection: 'row',
    alignItems: 'stretch',
  },
  tab: { flex: 1, minWidth: 44, height: 54, alignItems: 'center', justifyContent: 'center' },
  hitTarget: { minWidth: 44, height: 54, alignItems: 'center', justifyContent: 'center' },
  lens: { position: 'absolute', left: 0, top: 1, bottom: 1, borderRadius: 29 },
  lensMaterial: { flex: 1, borderRadius: 29 },
  lensTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderRadius: 29,
    borderWidth: StyleSheet.hairlineWidth,
  },
  reflection: {
    position: 'absolute',
    left: 13,
    right: 13,
    top: 3,
    height: StyleSheet.hairlineWidth,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.8)',
  },
  refraction: {
    position: 'absolute',
    width: '45%',
    height: '160%',
    top: '-30%',
    left: '18%',
    borderRadius: 30,
    backgroundColor: 'rgba(255,255,255,0.12)',
  },
})
