import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import Pressable from '../../platform/PlatformPressable'
import { Text, TextInput } from '../../components/ui/Typography'
import { FONT_FAMILY } from '../../lib/fonts'
import { supabase } from '../../lib/supabase'
import { resetFinancialData } from '../../../../shared/resetFinancialData'

export default function ResetDataCard({ userId, colors, onReset }) {
  const [expanded, setExpanded] = useState(false)
  const [password, setPassword] = useState('')
  const [confirmed, setConfirmed] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const inFlight = useRef(false)
  const mounted = useRef(true)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  const disabled = busy || !password || !confirmed

  async function submit() {
    if (disabled || inFlight.current) return
    inFlight.current = true
    setBusy(true)
    setError('')
    try {
      await resetFinancialData(supabase, { userId, password, confirmed })
      // Clear root data even if the user navigated away while the request ran.
      onReset(userId)
    } catch (resetError) {
      if (mounted.current) setError(resetError.message || 'Could not reset your data.')
    } finally {
      inFlight.current = false
      if (mounted.current) {
        setPassword('')
        setBusy(false)
      }
    }
  }

  function cancel() {
    if (inFlight.current) return
    setExpanded(false)
    setPassword('')
    setConfirmed(false)
    setError('')
  }

  return (
    <View style={[styles.card, { borderColor: colors.red, backgroundColor: colors.white }]}>
      <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
        Start fresh
      </Text>
      <Text style={[styles.description, { color: colors.muted }]}>
        Permanently delete all your income and expense transactions, budgets, savings goals and
        transfers, recurring reminders, and custom categories. Starter categories will be restored.
      </Text>
      <Text style={[styles.description, { color: colors.muted }]}>
        Your account, name, currency, and sign-in details stay the same. This cannot be undone.
      </Text>
      {!expanded ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => setExpanded(true)}
          style={[styles.button, { borderColor: colors.red }]}
        >
          <Text style={{ color: colors.red, fontWeight: '600' }}>Reset my data</Text>
        </Pressable>
      ) : (
        <>
          {!!error && (
            <Text accessibilityRole="alert" style={[styles.description, { color: colors.red }]}>
              {error}
            </Text>
          )}
          <Text style={[styles.label, { color: colors.ink }]}>Current password</Text>
          <TextInput
            autoFocus
            accessibilityLabel="Current password"
            secureTextEntry
            autoComplete="current-password"
            textContentType="password"
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={1024}
            editable={!busy}
            value={password}
            onChangeText={setPassword}
            placeholder="Enter your sign-in password"
            placeholderTextColor={colors.muted}
            style={[styles.input, { color: colors.ink, borderColor: colors.line }]}
          />
          <Pressable
            accessibilityRole="checkbox"
            accessibilityState={{ checked: confirmed, disabled: busy }}
            disabled={busy}
            onPress={() => setConfirmed((value) => !value)}
            style={styles.confirmation}
          >
            <Text
              accessibilityElementsHidden
              style={[styles.check, { color: colors.red, borderColor: colors.red }]}
            >
              {confirmed ? '✓' : ''}
            </Text>
            <Text style={[styles.confirmationText, { color: colors.ink }]}>
              I understand that my financial data will be permanently deleted.
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled, busy }}
            disabled={disabled}
            onPress={submit}
            style={[styles.button, { borderColor: colors.red, opacity: disabled ? 0.5 : 1 }]}
          >
            {busy && <ActivityIndicator color={colors.red} />}
            <Text style={{ color: colors.red, fontWeight: '600' }}>
              {busy ? 'Resetting your data…' : 'Permanently reset my data'}
            </Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: busy }}
            disabled={busy}
            onPress={cancel}
            style={[styles.button, { borderColor: colors.line }]}
          >
            <Text style={{ color: colors.ink }}>Cancel</Text>
          </Pressable>
        </>
      )}
    </View>
  )
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 21, marginBottom: 24 },
  title: { fontFamily: FONT_FAMILY.heading, fontSize: 18, fontWeight: '600', marginBottom: 12 },
  description: { fontSize: 13, lineHeight: 21, marginBottom: 14 },
  label: { fontSize: 13, fontWeight: '600', marginBottom: 8 },
  input: { minHeight: 48, paddingHorizontal: 14, borderRadius: 12, borderWidth: 1, fontSize: 15 },
  confirmation: {
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 12,
    marginVertical: 18,
    minHeight: 44,
  },
  check: {
    width: 24,
    height: 24,
    borderRadius: 4,
    borderWidth: 1,
    textAlign: 'center',
    lineHeight: 22,
  },
  confirmationText: { flex: 1, fontSize: 13, lineHeight: 21 },
  button: {
    minHeight: 48,
    padding: 14,
    borderWidth: 1,
    borderRadius: 12,
    flexDirection: 'row',
    justifyContent: 'center',
    alignItems: 'center',
    gap: 10,
    marginTop: 10,
  },
})
