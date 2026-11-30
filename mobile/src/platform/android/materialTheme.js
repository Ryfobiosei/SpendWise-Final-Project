// SpendWise's green identity expressed as Material 3 surface/color roles.
export const materialLight = {
  surface: '#f5f8f3',
  surfaceLow: '#eff4ed',
  surfaceContainer: '#e9efe7',
  surfaceHigh: '#e2eadf',
  primaryContainer: '#ccebd9',
  onPrimaryContainer: '#0b5138',
  outline: '#728278',
  outlineVariant: '#c2cfc3',
  ripple: '#176b5024',
}
export const materialDark = {
  surface: '#101b15',
  surfaceLow: '#17241c',
  surfaceContainer: '#1d2b22',
  surfaceHigh: '#28392d',
  primaryContainer: '#28513c',
  onPrimaryContainer: '#c6efd5',
  outline: '#8c9e91',
  outlineVariant: '#405347',
  ripple: '#8bd3aa30',
}
export const materialTheme = (scheme) => (scheme === 'dark' ? materialDark : materialLight)
