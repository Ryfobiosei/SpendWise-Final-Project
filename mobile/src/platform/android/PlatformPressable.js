import React, { forwardRef } from 'react'
import { Pressable, useColorScheme } from 'react-native'
import { materialTheme } from './materialTheme'

export default forwardRef(function PlatformPressable({ style, android_ripple, ...props }, ref) {
  const material = materialTheme(useColorScheme())
  return (
    <Pressable
      ref={ref}
      {...props}
      android_ripple={android_ripple || { color: material.ripple }}
      style={(state) => [
        typeof style === 'function' ? style(state) : style,
        { minHeight: 48, borderRadius: 24, overflow: 'hidden' },
      ]}
    />
  )
})
