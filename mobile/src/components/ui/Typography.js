import React, { createContext, forwardRef, useContext } from 'react'
import { Platform, StyleSheet, Text as NativeText } from 'react-native'
import NativeTextInput from '../../platform/PlatformTextInput'
import { FONT_FAMILY } from '../../lib/fonts'

const FamilyContext = createContext(FONT_FAMILY.body)

// Nested emphasis inherits its parent's family, size, and weight. Explicit
// heading styles can select Sora; ordinary text and editable fields use DM Sans.
export const Text = forwardRef(function AppText({ style, ...props }, ref) {
  const inheritedFamily = useContext(FamilyContext)
  const family = StyleSheet.flatten(style)?.fontFamily || inheritedFamily
  return (
    <FamilyContext.Provider value={family}>
      <NativeText ref={ref} {...props} style={[{ fontFamily: family }, style]} />
    </FamilyContext.Provider>
  )
})

export const TextInput = forwardRef(function AppTextInput({ style, ...props }, ref) {
  return (
    <NativeTextInput
      ref={ref}
      {...props}
      style={[
        { fontFamily: FONT_FAMILY.body },
        style,
        Platform.OS === 'android' && { minHeight: 56, borderRadius: 4 },
      ]}
    />
  )
})
