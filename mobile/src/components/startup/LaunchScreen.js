import React, { useEffect, useState } from 'react'
import {
  AccessibilityInfo,
  Animated,
  Image,
  Platform,
  StatusBar,
  StyleSheet,
  Text,
  View,
} from 'react-native'
import * as SplashScreen from 'expo-splash-screen'
import { FONT_FAMILY } from '../../lib/fonts'

// Hold the native logo until this matching React screen has actually painted.
// Expo's API also tolerates development binaries without the native module.
SplashScreen.preventAutoHideAsync().catch(() => {})

const BACKGROUND = '#033a2e'
const LOGO = require('../../../assets/splash-icon.png')

export default function LaunchScreen({ ready, fontsLoaded, fontsSettled, children }) {
  const [opacity] = useState(() => new Animated.Value(1))
  const [visible, setVisible] = useState(true)
  const [logoLoaded, setLogoLoaded] = useState(false)
  const [splashLaidOut, setSplashLaidOut] = useState(false)
  const [contentLaidOut, setContentLaidOut] = useState(false)
  const [nativeHidden, setNativeHidden] = useState(false)
  const [reduceMotion, setReduceMotion] = useState(() =>
    Platform.OS === 'web'
      ? (globalThis.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false)
      : true,
  )

  useEffect(() => {
    let mounted = true
    if (Platform.OS === 'web') {
      const preference = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)')
      const changed = (event) => setReduceMotion(event.matches)
      preference?.addEventListener?.('change', changed)
      return () => preference?.removeEventListener?.('change', changed)
    }
    AccessibilityInfo.isReduceMotionEnabled?.()
      .then((enabled) => {
        if (mounted) setReduceMotion(enabled)
      })
      .catch(() => {})
    const subscription = AccessibilityInfo.addEventListener?.(
      'reduceMotionChanged',
      setReduceMotion,
    )
    return () => {
      mounted = false
      subscription?.remove?.()
    }
  }, [])

  useEffect(() => {
    if (!splashLaidOut || !logoLoaded || !fontsSettled) return undefined
    let mounted = true
    SplashScreen.hideAsync()
      .catch(() => {})
      .finally(() => {
        if (mounted) setNativeHidden(true)
      })
    return () => {
      mounted = false
    }
  }, [splashLaidOut, logoLoaded, fontsSettled])

  useEffect(() => {
    if (!ready || !contentLaidOut || !nativeHidden || !visible) return undefined
    const fade = Animated.timing(opacity, {
      toValue: 0,
      duration: reduceMotion ? 0 : 280,
      useNativeDriver: true,
    })
    fade.start(({ finished }) => {
      if (finished) setVisible(false)
    })
    return () => fade.stop()
  }, [ready, contentLaidOut, nativeHidden, visible, reduceMotion, opacity])

  return (
    <View style={styles.root}>
      {ready && (
        <View
          style={styles.content}
          onLayout={() => setContentLaidOut(true)}
          accessibilityElementsHidden={visible}
          importantForAccessibility={visible ? 'no-hide-descendants' : 'auto'}
        >
          {children}
        </View>
      )}
      {visible && (
        <Animated.View
          style={[styles.splash, { opacity }]}
          onLayout={() => setSplashLaidOut(true)}
          accessible
          accessibilityRole="progressbar"
          accessibilityLabel="Opening SpendWise"
          accessibilityState={{ busy: true }}
        >
          <StatusBar barStyle="light-content" backgroundColor={BACKGROUND} />
          <View style={styles.logoAnchor}>
            <Image
              source={LOGO}
              defaultSource={LOGO}
              style={styles.logo}
              resizeMode="contain"
              accessible={false}
              onLoadEnd={() => setLogoLoaded(true)}
            />
            <Text
              allowFontScaling={false}
              style={[styles.wordmark, fontsLoaded && { fontFamily: FONT_FAMILY.heading }]}
            >
              Spend<Text style={styles.accent}>Wise</Text>
            </Text>
          </View>
        </Animated.View>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: BACKGROUND },
  content: { flex: 1 },
  splash: {
    ...StyleSheet.absoluteFill,
    backgroundColor: BACKGROUND,
    alignItems: 'center',
    justifyContent: 'center',
    zIndex: 10,
  },
  // Match the native plugin's 168-point image so the logo stays in place.
  logoAnchor: { width: 168, height: 168 },
  logo: { width: 168, height: 168 },
  wordmark: {
    position: 'absolute',
    top: 180,
    left: -46,
    right: -46,
    color: '#ffffff',
    textAlign: 'center',
    fontSize: 28,
    lineHeight: 38,
    fontWeight: '600',
    letterSpacing: -1,
  },
  accent: { color: '#d8edab' },
})
