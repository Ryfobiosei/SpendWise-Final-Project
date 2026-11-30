import React, { forwardRef } from 'react'
import { Pressable, StyleSheet, Text, TextInput, View } from 'react-native'
import { DateTimePickerAndroid } from '@react-native-community/datetimepicker'
import Icon from '../../components/ui/icons/Icon'

const pad = (number) => String(number).padStart(2, '0')
const dateString = (date) =>
  `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`

export default forwardRef(function PlatformTextInput(
  {
    accessibilityLabel = '',
    value,
    onChangeText,
    style,
    placeholder,
    placeholderTextColor,
    editable,
    ...props
  },
  ref,
) {
  const date = /\bdate\b/i.test(accessibilityLabel)
  const time = /\btime\b.*HH[:.]?MM/i.test(accessibilityLabel)
  const month = /^Month \(YYYY-MM\)$/i.test(accessibilityLabel)
  if ((!date && !time && !month) || props.multiline)
    return (
      <TextInput
        ref={ref}
        accessibilityLabel={accessibilityLabel}
        value={value}
        onChangeText={onChangeText}
        style={style}
        placeholder={placeholder}
        placeholderTextColor={placeholderTextColor}
        editable={editable}
        {...props}
      />
    )
  const flat = StyleSheet.flatten(style) || {}
  const optional = /optional/i.test(accessibilityLabel)
  const label = accessibilityLabel.replace(/\s*\([^)]*\)/g, '')
  const open = () => {
    let selected = new Date()
    if (time && /^\d{2}:\d{2}$/.test(value || ''))
      selected.setHours(Number(value.slice(0, 2)), Number(value.slice(3)), 0, 0)
    else if (/^\d{4}-\d{2}(?:-\d{2})?$/.test(value || '')) {
      const [year, monthNumber, day = 1] = value.split('-').map(Number)
      selected = new Date(year, monthNumber - 1, day, 12)
    }
    DateTimePickerAndroid.open({
      value: selected,
      mode: time ? 'time' : 'date',
      is24Hour: time || undefined,
      design: 'material',
      title: label,
      onValueChange: (_event, next) =>
        onChangeText?.(
          time
            ? `${pad(next.getHours())}:${pad(next.getMinutes())}`
            : month
              ? dateString(next).slice(0, 7)
              : dateString(next),
        ),
    })
  }
  return (
    <View style={styles.row}>
      <Pressable
        ref={ref}
        accessibilityRole="button"
        accessibilityLabel={`${label}, ${value || 'not set'}`}
        accessibilityHint="Opens the Android picker"
        disabled={editable === false}
        android_ripple={{ color: '#176b5024' }}
        onPress={open}
        style={[style, styles.picker, { flex: 1 }]}
      >
        <Text
          style={{
            fontFamily: flat.fontFamily,
            color: value ? flat.color : placeholderTextColor,
            fontSize: flat.fontSize || 15,
            flex: 1,
          }}
        >
          {value || (optional ? 'Not set' : placeholder || `Choose ${time ? 'time' : 'date'}`)}
        </Text>
        <Icon name={time ? 'recurring' : 'calendar'} size={20} color={flat.color || '#176b50'} />
      </Pressable>
      {optional && !!value && (
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`Clear ${label.toLowerCase()}`}
          disabled={editable === false}
          android_ripple={{ color: '#176b5024' }}
          onPress={() => onChangeText?.('')}
          style={styles.clear}
        >
          <Icon name="close" size={20} color={flat.color || '#176b50'} />
        </Pressable>
      )}
    </View>
  )
})

const styles = StyleSheet.create({
  row: { flexDirection: 'row', alignItems: 'center' },
  picker: { flexDirection: 'row', alignItems: 'center', gap: 12, overflow: 'hidden' },
  clear: {
    width: 48,
    height: 48,
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 24,
    overflow: 'hidden',
  },
})
