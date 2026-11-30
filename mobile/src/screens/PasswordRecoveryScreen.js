import React, { useRef, useState } from 'react'
import {
  ActivityIndicator,
  Image,
  KeyboardAvoidingView,
  Platform,
  ScrollView,
  StatusBar,
  StyleSheet,
  View,
} from 'react-native'
import * as Linking from 'expo-linking'
import SafeAreaView from '../platform/PlatformSafeArea'
import Pressable from '../platform/PlatformPressable'
import { Text, TextInput } from '../components/ui/Typography'
import GlassSurface from '../components/ui/GlassSurface'
import Icon from '../components/ui/icons/Icon'
import { FONT_FAMILY } from '../lib/fonts'
import { supabase } from '../lib/supabase'
import { passwordChecks } from '../../../shared/passwordRecovery'

function SecretField({ label, value, onChange, disabled, colors, confirm }) {
  const [visible, setVisible] = useState(false)
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
      <View style={[styles.secret, { borderColor: colors.line, backgroundColor: colors.paper }]}>
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChange}
          editable={!disabled}
          secureTextEntry={!visible}
          autoCapitalize="none"
          autoCorrect={false}
          autoComplete="new-password"
          textContentType="newPassword"
          placeholder={confirm ? 'Enter your new password again' : 'At least 8 characters'}
          placeholderTextColor={colors.muted}
          style={[styles.secretInput, { color: colors.ink }]}
        />
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={`${visible ? 'Hide' : 'Show'} ${label.toLowerCase()}`}
          disabled={disabled}
          onPress={() => setVisible(!visible)}
          style={styles.showPassword}
        >
          <Icon name={visible ? 'eye-off' : 'eye'} size={21} color={colors.muted} />
        </Pressable>
      </View>
    </View>
  )
}

function RecoveryButton({ title, onPress, disabled, busy, colors }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled, busy }}
      disabled={disabled}
      onPress={onPress}
      style={[styles.button, { backgroundColor: colors.green, opacity: disabled ? 0.45 : 1 }]}
    >
      {busy ? (
        <ActivityIndicator color={colors.inverse} />
      ) : (
        <>
          <Text style={[styles.buttonText, { color: colors.inverse }]}>{title}</Text>
          <Icon name="arrow-right" size={18} color={colors.inverse} />
        </>
      )}
    </Pressable>
  )
}

export default function PasswordRecoveryScreen({ colors, session, recoveryError, onComplete }) {
  const [password, setPassword] = useState('')
  const [confirmation, setConfirmation] = useState('')
  const [email, setEmail] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [complete, setComplete] = useState(false)
  const [sent, setSent] = useState(false)
  const [invalid, setInvalid] = useState(false)
  const operation = useRef(false)
  const ready = !!session && !recoveryError && !invalid
  const checks = passwordChecks(password, confirmation)
  const dark = colors.ink === '#edf3ef'
  const stage = complete ? 'success' : sent ? 'sent' : ready ? 'password' : 'link'

  async function run(action) {
    if (operation.current) return
    operation.current = true
    setBusy(true)
    setError('')
    try {
      await action()
    } catch (failure) {
      setError(failure.message || 'Something went wrong. Please try again.')
    } finally {
      operation.current = false
      setBusy(false)
    }
  }
  function save() {
    if (!ready || !checks.length || !checks.matches) return
    run(async () => {
      const { error: failure } = await supabase.auth.updateUser({ password })
      if (failure) {
        if (
          failure.status === 401 ||
          /session.*(missing|expired)|refresh token/i.test(failure.message || '')
        ) {
          setInvalid(true)
          setPassword('')
          setConfirmation('')
        }
        throw failure
      }
      setPassword('')
      setConfirmation('')
      setComplete(true)
    })
  }
  function send() {
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) {
      setError('Enter a valid email address.')
      return
    }
    run(async () => {
      const { error: failure } = await supabase.auth.resetPasswordForEmail(email.trim(), {
        redirectTo: Linking.createURL('auth/callback'),
      })
      if (failure) throw failure
      setSent(true)
    })
  }
  function leave() {
    if (stage !== 'password') {
      onComplete()
      return
    }
    run(async () => {
      const { error: failure } = await supabase.auth.signOut({ scope: 'local' })
      if (failure) throw failure
      onComplete()
    })
  }

  const copy = {
    password: [
      'A fresh start.',
      'Choose a new password for your account. Your plans and progress stay with you.',
    ],
    success: ['You’re all set.', 'Your password has been updated. You can get back to your plans.'],
    sent: [
      'Check your inbox.',
      'If an account uses that address, a new reset link is on its way. Open the most recent email to continue.',
    ],
    link: [
      'Let’s get a fresh link.',
      'This reset link has expired or is no longer available. Request a new one below.',
    ],
  }[stage]

  return (
    <SafeAreaView style={[styles.safe, { backgroundColor: colors.paper }]}>
      <StatusBar
        barStyle={dark ? 'light-content' : 'dark-content'}
        backgroundColor={colors.paper}
      />
      <KeyboardAvoidingView
        style={styles.safe}
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
      >
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
          <View style={styles.brand}>
            <Image
              source={require('../../assets/spendwise-wallet.png')}
              style={styles.brandIcon}
              resizeMode="contain"
              accessible={false}
            />
            <Text style={[styles.brandName, { color: colors.ink }]}>SpendWise</Text>
          </View>
          <GlassSurface variant="card" colorScheme={dark ? 'dark' : 'light'} style={styles.card}>
            <View style={[styles.symbol, { backgroundColor: colors.pale }]}>
              <Icon name={complete ? 'check' : 'shield'} size={30} color={colors.green} />
            </View>
            <Text style={[styles.eyebrow, { color: colors.green }]}>
              A LITTLE RESET. A FRESH START.
            </Text>
            <Text accessibilityRole="header" style={[styles.title, { color: colors.ink }]}>
              {copy[0]}
            </Text>
            <Text style={[styles.copy, { color: colors.muted }]}>{copy[1]}</Text>
            {stage === 'password' && (
              <>
                <View style={styles.steps}>
                  <Icon name="check" size={16} color={colors.green} />
                  <Text style={[styles.step, { color: colors.green }]}>Link verified</Text>
                  <Text style={[styles.step, { color: colors.muted }]}>→</Text>
                  <Text style={[styles.step, { color: colors.ink }]}>New password</Text>
                </View>
                <SecretField
                  label="New password"
                  value={password}
                  onChange={setPassword}
                  colors={colors}
                  disabled={busy}
                />
                <SecretField
                  label="Confirm new password"
                  value={confirmation}
                  onChange={setConfirmation}
                  colors={colors}
                  disabled={busy}
                  confirm
                />
                <View accessibilityLiveRegion="polite" style={styles.requirements}>
                  {[
                    [checks.length, 'At least 8 characters'],
                    [checks.matches, 'Both passwords match'],
                  ].map(([met, label]) => (
                    <View key={label} style={styles.requirement}>
                      <Icon
                        name={met ? 'check' : 'shield'}
                        size={15}
                        color={met ? colors.green : colors.muted}
                      />
                      <Text
                        style={[
                          styles.requirementText,
                          { color: met ? colors.green : colors.muted },
                        ]}
                      >
                        {label}
                      </Text>
                    </View>
                  ))}
                </View>
              </>
            )}
            {stage === 'link' && (
              <View style={styles.field}>
                <Text style={[styles.label, { color: colors.ink }]}>Email address</Text>
                <TextInput
                  accessibilityLabel="Email address"
                  value={email}
                  onChangeText={setEmail}
                  editable={!busy}
                  autoCapitalize="none"
                  autoCorrect={false}
                  autoComplete="email"
                  keyboardType="email-address"
                  placeholder="you@example.com"
                  placeholderTextColor={colors.muted}
                  style={[
                    styles.email,
                    { color: colors.ink, borderColor: colors.line, backgroundColor: colors.paper },
                  ]}
                />
              </View>
            )}
            {!!error && (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.red }]}>
                {error}
              </Text>
            )}
            {stage === 'password' && (
              <RecoveryButton
                title="Save new password"
                onPress={save}
                disabled={busy || !checks.length || !checks.matches}
                busy={busy}
                colors={colors}
              />
            )}
            {stage === 'link' && (
              <RecoveryButton
                title="Send a new reset link"
                onPress={send}
                disabled={busy || !email.trim()}
                busy={busy}
                colors={colors}
              />
            )}
            {stage === 'sent' && (
              <Text accessibilityLiveRegion="polite" style={[styles.copy, { color: colors.muted }]}>
                Check your spam folder too. This message doesn’t confirm whether an account exists.
              </Text>
            )}
            {stage === 'success' && (
              <RecoveryButton title="Continue to SpendWise" onPress={onComplete} colors={colors} />
            )}
            {stage !== 'success' && (
              <Pressable
                accessibilityRole="button"
                disabled={busy}
                onPress={leave}
                style={styles.back}
              >
                <Text style={{ color: colors.green, fontSize: 14, fontWeight: '600' }}>
                  {stage === 'password'
                    ? 'Cancel reset'
                    : session
                      ? 'Back to SpendWise'
                      : 'Back to sign in'}
                </Text>
              </Pressable>
            )}
          </GlassSurface>
          <Text style={[styles.footer, { color: colors.muted }]}>Your next step starts here.</Text>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  content: {
    flexGrow: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 24,
    paddingBottom: 40,
  },
  brand: { flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 28 },
  brandIcon: { width: 36, height: 36 },
  brandName: {
    fontFamily: FONT_FAMILY.heading,
    fontSize: 22,
    fontWeight: '700',
    letterSpacing: -0.8,
  },
  card: { width: '100%', maxWidth: 440, borderRadius: 24, padding: 24 },
  symbol: {
    width: 62,
    height: 62,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 24,
  },
  eyebrow: { fontSize: 10, fontWeight: '600', letterSpacing: 1, marginBottom: 12 },
  title: {
    fontFamily: FONT_FAMILY.heading,
    fontSize: 28,
    fontWeight: '600',
    letterSpacing: -1,
    marginBottom: 12,
  },
  copy: { fontSize: 14, lineHeight: 22, marginBottom: 24 },
  steps: { flexDirection: 'row', alignItems: 'center', gap: 7, marginBottom: 26 },
  step: { fontSize: 12, fontWeight: '500' },
  field: { marginBottom: 18 },
  label: { fontSize: 13, fontWeight: '500', marginBottom: 9 },
  secret: {
    borderWidth: 1,
    borderRadius: Platform.OS === 'android' ? 4 : 12,
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 56,
  },
  secretInput: { flex: 1, minWidth: 0, minHeight: 56, fontSize: 15, paddingHorizontal: 14 },
  showPassword: { width: 48, minHeight: 56, alignItems: 'center', justifyContent: 'center' },
  email: { minHeight: 56, borderWidth: 1, borderRadius: 12, paddingHorizontal: 14, fontSize: 15 },
  requirements: { gap: 10, marginBottom: 24 },
  requirement: { flexDirection: 'row', alignItems: 'center', gap: 8 },
  requirementText: { fontSize: 12 },
  button: {
    minHeight: 50,
    borderRadius: Platform.OS === 'android' ? 25 : 13,
    paddingHorizontal: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    gap: 12,
  },
  buttonText: { fontSize: 14, fontWeight: '600', flexShrink: 1 },
  back: { minHeight: 48, marginTop: 15, alignItems: 'center', justifyContent: 'center' },
  error: { fontSize: 13, lineHeight: 20, marginBottom: 18 },
  footer: { fontSize: 11, marginTop: 26 },
})
