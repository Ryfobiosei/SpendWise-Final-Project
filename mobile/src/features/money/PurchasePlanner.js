import React, { useState } from 'react'
import { Keyboard, ScrollView, StyleSheet, View } from 'react-native'
import Pressable from '../../platform/PlatformPressable'
import { Text, TextInput } from '../../components/ui/Typography'
import GlassSurface from '../../components/ui/GlassSurface'
import { estimatePurchasePlan } from '../../../../shared/moneyPlanning'
import { localDate } from '../../../../shared/expenseCapture'

export default function PurchasePlanner({ data, currency, colors }) {
  const [form, setForm] = useState({
    name: '',
    cost: '',
    saved: '0',
    monthlyIncome: '',
    monthlyExpenses: '',
    buffer: '0',
    otherGoalAllocations: '0',
    contribution: '',
    frequency: 'weekly',
    startDate: localDate(),
    paydayIntervalDays: '30',
  })
  const [result, setResult] = useState(null)
  const [error, setError] = useState('')
  const scheme = colors.ink === '#edf3ef' ? 'dark' : 'light'
  const money = (value) =>
    new Intl.NumberFormat('en', { style: 'currency', currency }).format(value)
  const patch = (key, value) => {
    setForm((current) => ({ ...current, [key]: value }))
    setResult(null)
    setError('')
  }
  const button = (label, onPress, selected = false) => (
    <Pressable
      key={label}
      accessibilityRole="button"
      accessibilityState={{ selected }}
      onPress={onPress}
    >
      <GlassSurface
        colorScheme={scheme}
        interactive
        variant={selected ? 'selection' : 'control'}
        style={styles.button}
      >
        <Text style={{ color: selected ? colors.green : colors.ink, fontSize: 12 }}>{label}</Text>
      </GlassSurface>
    </Pressable>
  )
  function estimate() {
    Keyboard.dismiss()
    try {
      if ((form.monthlyIncome === '') !== (form.monthlyExpenses === ''))
        throw new Error(
          'Enter both monthly income and expenses, or leave both blank for a contribution scenario.',
        )
      setResult(
        estimatePurchasePlan({
          ...form,
          ...(form.monthlyIncome === ''
            ? { monthlyIncome: undefined, monthlyExpenses: undefined }
            : {}),
        }),
      )
      setError('')
    } catch (failure) {
      setError(failure.message)
      setResult(null)
    }
  }
  return (
    <GlassSurface variant="card" colorScheme={scheme} style={styles.card}>
      <Text style={[styles.title, { color: colors.ink }]}>When could you afford it?</Text>
      <Text style={[styles.copy, { color: colors.muted }]}>
        Compare contributions after expenses, debts, other goals and your buffer. This estimate does
        not move money.
      </Text>
      {!!data.goals?.length && (
        <>
          <Text style={[styles.label, { color: colors.muted }]}>START FROM A SAVINGS GOAL</Text>
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={styles.choices}
          >
            {data.goals.map((goal) =>
              button(goal.name, () => {
                setForm((current) => ({
                  ...current,
                  name: goal.name,
                  cost: String(goal.target_amount),
                  saved: String(goal.saved_amount || 0),
                }))
                setResult(null)
              }),
            )}
          </ScrollView>
        </>
      )}
      {[
        ['name', 'Purchase or goal', 'default'],
        ['cost', 'Purchase cost', 'decimal-pad'],
        ['saved', 'Already saved', 'decimal-pad'],
        ['monthlyIncome', 'Expected monthly income (optional)', 'decimal-pad'],
        ['monthlyExpenses', 'Expected monthly expenses (optional)', 'decimal-pad'],
        ['buffer', 'Monthly safety buffer', 'decimal-pad'],
        ['otherGoalAllocations', 'Monthly debts and other goal commitments', 'decimal-pad'],
        ['contribution', 'Chosen contribution (optional)', 'decimal-pad'],
        ['startDate', 'First contribution date (YYYY-MM-DD)', 'default'],
        ...(form.frequency === 'payday'
          ? [['paydayIntervalDays', 'Days between paydays', 'number-pad']]
          : []),
      ].map(([key, label, keyboardType]) => (
        <View key={key} style={styles.field}>
          <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
          <TextInput
            accessibilityLabel={label}
            value={form[key]}
            onChangeText={(value) => patch(key, value)}
            keyboardType={keyboardType}
            maxLength={key === 'name' ? 80 : 30}
            placeholder={keyboardType === 'decimal-pad' ? '0.00' : ''}
            placeholderTextColor={colors.muted}
            style={[
              styles.input,
              { color: colors.ink, borderColor: colors.line, backgroundColor: colors.paper },
            ]}
          />
        </View>
      ))}
      <Text style={[styles.label, { color: colors.ink }]}>Contribution frequency</Text>
      <View style={styles.choices}>
        {['daily', 'weekly', 'monthly', 'payday'].map((frequency) =>
          button(frequency, () => patch('frequency', frequency), frequency === form.frequency),
        )}
      </View>
      {!!error && (
        <Text accessibilityRole="alert" style={[styles.copy, { color: colors.red }]}>
          {error}
        </Text>
      )}
      {button('Estimate completion date', estimate)}
      {result && (
        <View accessibilityLiveRegion="polite" style={styles.result}>
          <Text style={[styles.title, { color: colors.green }]}>
            {result.estimatedCompletionDate || 'Adjust your plan'}
          </Text>
          <Text style={[styles.copy, { color: colors.muted }]}>{result.explanation}</Text>
          <Text style={[styles.copy, { color: colors.ink }]}>
            Remaining {money(result.remaining)} · Contribution {money(result.contribution)}{' '}
            {result.frequency}
          </Text>
          {result.warnings.map((warning) => (
            <Text key={warning} style={[styles.copy, { color: colors.amber }]}>
              {warning}
            </Text>
          ))}
          {result.schedule.slice(0, 12).map((row) => (
            <View key={row.date} style={[styles.schedule, { borderColor: colors.line }]}>
              <Text style={{ color: colors.muted }}>{row.date}</Text>
              <Text style={{ color: colors.ink }}>{money(row.amount)}</Text>
            </View>
          ))}
          {result.schedule.length > 12 && (
            <Text style={[styles.copy, { color: colors.muted }]}>
              Showing 12 of {result.contributionsRequired} contributions.
            </Text>
          )}
        </View>
      )}
    </GlassSurface>
  )
}
const styles = StyleSheet.create({
  card: { borderRadius: 22, padding: 20, marginBottom: 22 },
  title: { fontSize: 19, fontWeight: '600', marginBottom: 10 },
  copy: { fontSize: 13, lineHeight: 21, marginBottom: 12 },
  label: { fontSize: 12, marginBottom: 8 },
  field: { marginBottom: 16 },
  input: { borderWidth: 1, borderRadius: 13, minHeight: 48, paddingHorizontal: 13, fontSize: 14 },
  choices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 16 },
  button: {
    borderRadius: 13,
    padding: 12,
    minHeight: 44,
    alignItems: 'center',
    justifyContent: 'center',
  },
  result: { marginTop: 22 },
  schedule: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingVertical: 12,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
})
