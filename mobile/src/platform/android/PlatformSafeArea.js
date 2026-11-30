import React from 'react'
import { SafeAreaView } from 'react-native-safe-area-context'
export default function PlatformSafeArea(props) {
  return <SafeAreaView edges={['top']} {...props} />
}
