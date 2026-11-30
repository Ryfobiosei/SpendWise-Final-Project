import { Platform } from 'react-native'
import { materialDark, materialLight } from '../platform/android/materialTheme'

export const LIGHT_COLORS = {
  ink: '#182622',
  muted: '#56665d',
  green: '#176b50',
  green2: '#348b69',
  pale: '#e9f3ed',
  paper: '#e7eeea',
  white: '#ffffff',
  line: '#cbd8d0',
  red: '#c45953',
  amber: '#a97624',
  navy: '#173b2f',
  inverse: '#ffffff',
  soft: '#dde8e1',
  accent: '#d8edab',
  ...(Platform.OS === 'android'
    ? {
        paper: materialLight.surface,
        white: materialLight.surfaceLow,
        pale: materialLight.primaryContainer,
        line: materialLight.outlineVariant,
        soft: materialLight.surfaceContainer,
      }
    : {}),
}

export const DARK_COLORS = {
  ink: '#edf3ef',
  muted: '#99aaa1',
  green: '#8bd3aa',
  green2: '#79bf97',
  pale: '#243b30',
  paper: '#111a16',
  white: '#1a2720',
  line: '#2d3c33',
  red: '#efa89f',
  amber: '#e7c489',
  navy: '#204536',
  inverse: '#152a20',
  soft: '#213028',
  accent: '#d8edab',
  ...(Platform.OS === 'android'
    ? {
        paper: materialDark.surface,
        white: materialDark.surfaceLow,
        pale: materialDark.primaryContainer,
        line: materialDark.outlineVariant,
        soft: materialDark.surfaceContainer,
      }
    : {}),
}
