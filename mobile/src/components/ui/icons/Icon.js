import React from 'react'
import { Image, Platform, UIManager } from 'react-native'
import IconArtwork from './IconArtwork'
import iconAssets from './iconAssets'

const aliases = {
  Overview: 'overview',
  Activity: 'activity',
  Budgets: 'budgets',
  Insights: 'insights',
  More: 'more',
  'Savings goals': 'goals',
  'Recurring reminders': 'recurring',
  'Weekly summary': 'reports',
  Categories: 'categories',
  Settings: 'settings',
  transactions: 'activity',
  analytics: 'insights',
  target: 'goals',
  budget: 'budgets',
  save: 'goals',
  income: 'arrow-down-left',
  expense: 'arrow-up-right',
  '−': 'minus',
  '＋': 'plus',
  '◷': 'budgets',
  '◎': 'goals',
  '↗': 'arrow-up-right',
  '↙': 'arrow-down-left',
  '↻': 'recurring',
  '▤': 'reports',
  '◈': 'categories',
  '⚙': 'settings',
}

// A JS update can reach an older development binary without SVG native views.
// Probe registration before evaluating react-native-svg or mounting its components.
export function nativeSvgAvailable(platform = Platform.OS, manager = UIManager) {
  if (platform === 'web') return true
  const rootView = platform === 'ios' ? 'RNSVGSvgView' : 'RNSVGSvgViewAndroid'
  try {
    return [rootView, 'RNSVGGroup', 'RNSVGPath', 'RNSVGCircle', 'RNSVGRect'].every(
      (name) => manager.hasViewManagerConfig?.(name) === true,
    )
  } catch {
    return false
  }
}

let svgComponents = null
if (nativeSvgAvailable()) {
  try {
    svgComponents = require('react-native-svg')
  } catch {
    // Keep navigation usable if the binary has an incomplete SVG installation.
  }
}

export default function Icon({
  name = 'overview',
  size = 22,
  color = '#176b50',
  active = false,
  strokeWidth = 1.7,
  style,
}) {
  const resolvedName = aliases[name] || name
  if (!svgComponents) {
    const source = iconAssets[resolvedName] || iconAssets.fallback
    return (
      <Image
        source={active ? source.active : source.regular}
        resizeMode="contain"
        accessible={false}
        aria-hidden={true}
        fadeDuration={0}
        style={[{ width: size, height: size, tintColor: color }, style]}
      />
    )
  }
  const Svg = svgComponents.default
  return (
    <Svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      color={color}
      stroke={color}
      strokeWidth={strokeWidth}
      strokeLinecap="round"
      strokeLinejoin="round"
      accessible={false}
      aria-hidden={true}
      focusable={false}
      style={style}
    >
      <IconArtwork
        name={resolvedName}
        components={svgComponents}
        accent={active ? (color.length === 7 ? color : '#176b50') + '18' : 'none'}
      />
    </Svg>
  )
}
