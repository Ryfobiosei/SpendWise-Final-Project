import React, { useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated, StyleSheet, View } from 'react-native'
import { Text } from './Typography'

export default function Skeleton({ label = 'Loading your workspace…', colors }) {
  const opacity = useRef(new Animated.Value(1)).current
  useEffect(() => {
    let active = true
    let animation
    const update = (reduce) => {
      animation?.stop()
      opacity.setValue(1)
      if (!reduce && active) {
        animation = Animated.loop(
          Animated.sequence([
            Animated.timing(opacity, { toValue: 0.45, duration: 800, useNativeDriver: true }),
            Animated.timing(opacity, { toValue: 1, duration: 800, useNativeDriver: true }),
          ]),
        )
        animation.start()
      }
    }
    AccessibilityInfo.isReduceMotionEnabled()
      .then(update)
      .catch(() => {})
    const listener = AccessibilityInfo.addEventListener('reduceMotionChanged', update)
    return () => {
      active = false
      animation?.stop()
      listener.remove()
    }
  }, [opacity])
  return (
    <View
      accessible
      accessibilityLabel={label}
      accessibilityState={{ busy: true }}
      style={styles.container}
    >
      <Text style={{ color: colors.muted, fontSize: 13 }}>{label}</Text>
      <Animated.View
        accessibilityElementsHidden
        importantForAccessibility="no-hide-descendants"
        style={{ opacity, gap: 14 }}
      >
        {[0, 1, 2].map((index) => (
          <View
            key={index}
            style={[styles.card, { borderColor: colors.line, backgroundColor: colors.white }]}
          >
            <View style={[styles.bar, { width: '45%', backgroundColor: colors.soft }]} />
            <View
              style={[styles.bar, { height: 28, width: '70%', backgroundColor: colors.soft }]}
            />
            <View style={[styles.bar, { backgroundColor: colors.soft }]} />
          </View>
        ))}
      </Animated.View>
    </View>
  )
}
const styles = StyleSheet.create({
  container: { width: '100%', gap: 16, paddingVertical: 16 },
  card: { borderWidth: 1, borderRadius: 18, padding: 20, gap: 14 },
  bar: { height: 12, borderRadius: 6, width: '100%' },
})
