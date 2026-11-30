import React, { useEffect, useRef } from 'react'
import { AccessibilityInfo, Animated, Modal, Pressable, View } from 'react-native'
import { Text } from './Typography'
import { FONT_FAMILY } from '../../lib/fonts'

export default function StatementImportSuccess({ result, colors, onDismiss }) {
  const scale = useRef(new Animated.Value(1)).current
  useEffect(() => {
    let active = true
    let animation
    const update = (reduce) => {
      animation?.stop()
      scale.setValue(1)
      if (active && !reduce && result.saved > 0) {
        scale.setValue(0.8)
        animation = Animated.spring(scale, {
          toValue: 1,
          speed: 18,
          bounciness: 7,
          useNativeDriver: true,
        })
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
  }, [scale, result.saved])
  return (
    <Modal transparent visible animationType="none" onRequestClose={onDismiss}>
      <View
        style={{
          flex: 1,
          justifyContent: 'center',
          alignItems: 'center',
          backgroundColor: '#00000066',
          padding: 24,
        }}
      >
        <View
          accessibilityViewIsModal
          style={{
            width: '100%',
            maxWidth: 440,
            borderWidth: 1,
            borderColor: colors.green,
            backgroundColor: colors.white,
            borderRadius: 20,
            padding: 22,
            gap: 14,
          }}
        >
          <Animated.View
            accessibilityElementsHidden
            importantForAccessibility="no-hide-descendants"
            style={{
              width: 60,
              height: 60,
              borderRadius: 30,
              alignItems: 'center',
              justifyContent: 'center',
              backgroundColor: colors.soft,
              transform: [{ scale }],
            }}
          >
            <Text style={{ color: colors.green, fontSize: 36 }}>✓</Text>
          </Animated.View>
          <View
            accessibilityLiveRegion="polite"
            accessible
            accessibilityLabel={`${result.saved ? 'Statement saved' : 'Statement already up to date'}. ${result.saved} new entries added. ${result.skipped} already imported entries skipped.`}
            style={{ gap: 8 }}
          >
            <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading, fontSize: 24 }}>
              {result.saved ? 'Statement saved!' : 'Already up to date'}
            </Text>
            <Text style={{ color: colors.ink }}>
              {result.saved} new {result.saved === 1 ? 'entry' : 'entries'} added
              {result.skipped ? ` · ${result.skipped} already imported entries skipped` : ''}.
            </Text>
            <Text style={{ color: colors.muted }}>
              Your confirmed activity is recorded. You can upload another statement whenever you’re
              ready.
            </Text>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Dismiss statement save confirmation"
            onPress={onDismiss}
            style={{
              padding: 14,
              alignItems: 'center',
              borderWidth: 1,
              borderColor: colors.line,
              borderRadius: 12,
            }}
          >
            <Text style={{ color: colors.ink }}>Done</Text>
          </Pressable>
        </View>
      </View>
    </Modal>
  )
}
