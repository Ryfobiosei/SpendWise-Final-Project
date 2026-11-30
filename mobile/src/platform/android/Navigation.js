import React from 'react'
import { Pressable, StyleSheet, View } from 'react-native'
import { useSafeAreaInsets } from 'react-native-safe-area-context'
import { Text } from '../../components/ui/Typography'
import Icon from '../../components/ui/icons/Icon'
import { materialTheme } from './materialTheme'

// Android destinations use stable labeled targets and a tonal active indicator.
export default function PlatformNavigation({ tabs, tab, theme, colors, onNavigate }) {
  const insets = useSafeAreaInsets()
  const material = materialTheme(theme)
  return (
    <View
      accessibilityRole="tablist"
      style={[
        styles.bar,
        { backgroundColor: material.surfaceContainer, paddingBottom: insets.bottom },
      ]}
    >
      {tabs.map((name) => {
        const selected = name === tab
        return (
          <Pressable
            key={name}
            accessibilityRole="tab"
            accessibilityLabel={name}
            accessibilityState={{ selected }}
            android_ripple={{ color: material.ripple }}
            onPress={() => onNavigate(name)}
            style={styles.destination}
          >
            <View
              style={[
                styles.indicator,
                { backgroundColor: selected ? material.primaryContainer : 'transparent' },
              ]}
            >
              <Icon
                name={name}
                size={24}
                color={selected ? material.onPrimaryContainer : colors.muted}
                active={selected}
              />
            </View>
            <Text
              numberOfLines={1}
              style={[
                styles.label,
                {
                  color: selected ? colors.ink : colors.muted,
                  fontWeight: selected ? '700' : '500',
                },
              ]}
            >
              {name}
            </Text>
          </Pressable>
        )
      })}
    </View>
  )
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', width: '100%' },
  destination: {
    flex: 1,
    minWidth: 48,
    minHeight: 80,
    paddingTop: 12,
    paddingBottom: 12,
    alignItems: 'center',
    gap: 4,
    overflow: 'hidden',
  },
  indicator: {
    width: 64,
    maxWidth: '90%',
    height: 32,
    borderRadius: 16,
    overflow: 'hidden',
    borderWidth: 1,
    borderColor: 'transparent',
    alignItems: 'center',
    justifyContent: 'center',
  },
  label: { fontSize: 11, lineHeight: 20 },
})
