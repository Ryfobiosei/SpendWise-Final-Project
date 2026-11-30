import React, { useSyncExternalStore } from 'react'
import { AccessibilityInfo, Platform, StyleSheet, View } from 'react-native'
import { requireOptionalNativeModule } from 'expo'
import { BlurView } from 'expo-blur'
import { GlassView, isGlassEffectAPIAvailable, isLiquidGlassAvailable } from 'expo-glass-effect'
import { materialTheme } from '../../platform/android/materialTheme'

const LIGHT_MATERIAL = {
  card: 'rgba(255,255,255,0.64)',
  selection: 'rgba(255,255,255,0.24)',
  dock: 'rgba(217,232,224,0.16)',
  lens: 'rgba(217,232,224,0.10)',
  control: 'rgba(217,232,224,0.30)',
}
const DARK_MATERIAL = {
  card: 'rgba(27,46,36,0.46)',
  selection: 'rgba(139,211,170,0.12)',
  dock: 'rgba(105,167,133,0.09)',
  lens: 'rgba(105,167,133,0.06)',
  control: 'rgba(105,167,133,0.14)',
}

// Every card and control shares the same accessibility query and native listener.
let reduceTransparency = true
let transparencySubscription
const transparencyListeners = new Set()

function updateTransparencyPreference(enabled) {
  if (reduceTransparency === enabled) return
  reduceTransparency = enabled
  transparencyListeners.forEach((listener) => listener())
}

function subscribeToTransparency(listener) {
  transparencyListeners.add(listener)
  if (transparencyListeners.size === 1) {
    if (Platform.OS === 'web') {
      const preference =
        typeof globalThis.matchMedia === 'function'
          ? globalThis.matchMedia('(prefers-reduced-transparency: reduce)')
          : null
      updateTransparencyPreference(preference?.matches ?? false)
      if (preference) {
        const onChange = (event) => updateTransparencyPreference(event.matches)
        if (typeof preference.addEventListener === 'function')
          preference.addEventListener('change', onChange)
        else preference.addListener?.(onChange)
        transparencySubscription = {
          remove: () => {
            if (typeof preference.removeEventListener === 'function')
              preference.removeEventListener('change', onChange)
            else preference.removeListener?.(onChange)
          },
        }
      }
    } else {
      // Some runtimes expose only a subset of AccessibilityInfo. Stay opaque
      // until the native preference is known, and tolerate absent event support.
      if (typeof AccessibilityInfo.isReduceTransparencyEnabled === 'function') {
        Promise.resolve(AccessibilityInfo.isReduceTransparencyEnabled())
          .then(updateTransparencyPreference)
          .catch(() => {})
      }
      transparencySubscription = AccessibilityInfo.addEventListener?.(
        'reduceTransparencyChanged',
        updateTransparencyPreference,
      )
    }
  }
  return () => {
    transparencyListeners.delete(listener)
    if (!transparencyListeners.size) {
      transparencySubscription?.remove?.()
      transparencySubscription = undefined
    }
  }
}

const getTransparencyPreference = () => reduceTransparency
const getServerTransparencyPreference = () => true

function nativeViewAvailable(moduleName, viewName) {
  try {
    if (!requireOptionalNativeModule(moduleName)) return false
    // An older development binary can register the module without this named view.
    return Boolean(globalThis.expo?.getViewConfig?.(moduleName, viewName))
  } catch {
    return false
  }
}

let capabilities
function getCapabilities() {
  if (capabilities) return capabilities
  let liquidGlass = false
  if (Platform.OS === 'ios') {
    try {
      liquidGlass =
        nativeViewAvailable('ExpoGlassEffect', 'GlassView') &&
        isLiquidGlassAvailable() &&
        isGlassEffectAPIAvailable()
    } catch {
      // Expo Go and development apps built before the native module was added.
    }
  }
  capabilities = {
    liquidGlass,
    blur:
      Platform.OS === 'web' ||
      (Platform.OS === 'ios' && nativeViewAvailable('ExpoBlur', 'ExpoBlurView')),
  }
  return capabilities
}

/**
 * Clear native glass for floating controls; light translucent cards and selection
 * lenses avoid stacking expensive native blur views inside scrolling content.
 */
export default function GlassSurface({
  children,
  style,
  intensity = 26,
  interactive = false,
  effectStyle = 'clear',
  colorScheme = 'light',
  variant = 'control',
  ...viewProps
}) {
  const opaque = useSyncExternalStore(
    subscribeToTransparency,
    getTransparencyPreference,
    getServerTransparencyPreference,
  )
  const dark = colorScheme === 'dark'
  if (Platform.OS === 'android') {
    const material = materialTheme(colorScheme)
    const backgroundColor =
      variant === 'selection' || variant === 'lens'
        ? material.primaryContainer
        : variant === 'card'
          ? material.surfaceLow
          : material.surfaceContainer
    return (
      <View
        {...viewProps}
        style={[
          styles.surface,
          { borderWidth: 0 },
          style,
          {
            backgroundColor: effectStyle === 'none' ? 'transparent' : backgroundColor,
            borderColor: material.outlineVariant,
          },
        ]}
      >
        {children}
      </View>
    )
  }
  const tabMaterial = variant === 'dock' || variant === 'lens'
  const radius = StyleSheet.flatten(style)?.borderRadius ?? 26
  const borderColor = dark
    ? 'rgba(222,255,237,0.20)'
    : variant === 'card'
      ? 'rgba(31,70,52,0.12)'
      : 'rgba(31,70,52,0.16)'
  const lightMaterial = LIGHT_MATERIAL[variant] ?? LIGHT_MATERIAL.control
  const darkMaterial = DARK_MATERIAL[variant] ?? DARK_MATERIAL.control
  const decorative = effectStyle !== 'none' && !opaque
  const surfaceStyle = [
    styles.surface,
    { borderColor },
    style,
    // A legacy card background must not cover the glass or its accessible fallback.
    { backgroundColor: opaque ? (dark ? '#1e2c24' : '#ffffff') : 'transparent' },
  ]
  const content = (
    <>
      {decorative && (
        <View
          pointerEvents="none"
          style={[
            styles.innerRim,
            {
              borderRadius: radius,
              borderTopColor: dark ? 'rgba(255,255,255,0.16)' : 'rgba(255,255,255,0.56)',
              borderBottomColor: dark ? 'rgba(0,0,0,0.16)' : 'rgba(61,106,83,0.08)',
              ...(variant === 'dock' ? { borderBottomWidth: 0 } : {}),
            },
          ]}
        />
      )}
      {children}
    </>
  )

  if (effectStyle === 'none') {
    return (
      <View {...viewProps} style={[surfaceStyle, styles.noEffect]}>
        {children}
      </View>
    )
  }
  if (opaque)
    return (
      <View {...viewProps} style={surfaceStyle}>
        {children}
      </View>
    )

  // Cards and the selected tab use a lightweight lens above their parent material.
  if (variant === 'card' || variant === 'selection') {
    return (
      <View
        {...viewProps}
        style={[surfaceStyle, { backgroundColor: dark ? darkMaterial : lightMaterial }]}
      >
        {content}
      </View>
    )
  }

  const native = getCapabilities()
  if (native.liquidGlass) {
    return (
      <GlassView
        {...viewProps}
        style={surfaceStyle}
        glassEffectStyle={effectStyle}
        isInteractive={interactive}
        colorScheme={colorScheme}
        tintColor={
          tabMaterial
            ? dark
              ? 'rgba(19,37,28,0.015)'
              : 'rgba(174,200,186,0.025)'
            : dark
              ? 'rgba(19,37,28,0.035)'
              : 'rgba(174,200,186,0.05)'
        }
      >
        {content}
      </GlassView>
    )
  }
  if (native.blur) {
    return (
      <BlurView
        {...viewProps}
        style={surfaceStyle}
        intensity={intensity}
        tint={dark ? 'systemUltraThinMaterialDark' : 'systemUltraThinMaterialLight'}
      >
        {!dark && (
          <View
            pointerEvents="none"
            style={[
              styles.lightMaterialTint,
              tabMaterial && { backgroundColor: 'rgba(141,181,161,0.05)' },
            ]}
          />
        )}
        {content}
      </BlurView>
    )
  }
  // Android has no native refractive glass. Sheets need a readable material
  // rather than showing the underlying screen's text through the form.
  const fallbackMaterial =
    Platform.OS === 'android' && variant === 'control'
      ? effectStyle === 'regular'
        ? dark
          ? 'rgba(26,39,32,0.98)'
          : 'rgba(231,238,234,0.98)'
        : dark
          ? 'rgba(26,39,32,0.82)'
          : 'rgba(231,238,234,0.82)'
      : dark
        ? darkMaterial
        : lightMaterial
  return (
    <View {...viewProps} style={[surfaceStyle, { backgroundColor: fallbackMaterial }]}>
      {content}
    </View>
  )
}

const styles = StyleSheet.create({
  surface: {
    overflow: 'hidden',
    borderWidth: StyleSheet.hairlineWidth,
    borderRadius: 26,
    borderCurve: 'continuous',
  },
  innerRim: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    borderTopWidth: StyleSheet.hairlineWidth,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  lightMaterialTint: {
    position: 'absolute',
    top: 0,
    right: 0,
    bottom: 0,
    left: 0,
    backgroundColor: 'rgba(141,181,161,0.12)',
  },
  noEffect: { backgroundColor: 'transparent', borderColor: 'transparent', borderWidth: 0 },
})
