import React, { useCallback, useEffect, useRef, useState } from 'react'
import {
  ActivityIndicator,
  Alert,
  Animated,
  AppState,
  Keyboard,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  useWindowDimensions,
  View,
} from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { Text, TextInput } from '../../components/ui/Typography'
import usePlatformInsets from '../../platform/usePlatformInsets'
import GlassSurface from '../../components/ui/GlassSurface'
import Icon from '../../components/ui/icons/Icon'
import { FONT_FAMILY } from '../../lib/fonts'
import { supabase } from '../../lib/supabase'
import {
  findExpenseDuplicates,
  localDate,
  newExpenseDraft,
  parseExpenseImport,
  parseExpenseText,
  validateExpenseDrafts,
} from '../../../../shared/expenseCapture'
import { saveExpenseBatch } from '../../../../shared/expenseCaptureService'
import {
  deleteCaptureDraft,
  extractExpenseDocument,
  getCapturePreferences,
  listCaptureDrafts,
  recordCaptureInvoicePayment,
  saveCaptureDraft,
  saveCapturePreferences,
} from '../../../../shared/expenseCaptureStorage'
import {
  clearCaptureReminders,
  configureCaptureReminder,
  requestCaptureNotificationPermission,
  subscribeCaptureReminder,
} from '../../services/captureReminders'

const DEFAULT_PREFERENCES = { templates: [], reminderEnabled: false, reminderTime: '20:00' }
const TABS = [
  ['quick', 'Quick add'],
  ['write', 'Type or speak'],
  ['receipt', 'Receipt'],
  ['multiple', 'Multiple'],
  ['inbox', 'Draft inbox'],
  ['reminder', 'Reminders'],
]
const money = (amount, currency) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(Number(amount) || 0)
const yesterday = () => {
  const date = new Date()
  date.setDate(date.getDate() - 1)
  return localDate(date)
}
const hasContent = (rows) => rows.some((row) => row.amount || row.description || row.categoryId)
const errorText = (error) => error?.message || 'Could not complete this action. Please try again.'

function Action({ title, onPress, colors, disabled, primary, danger, compact }) {
  if (Platform.OS === 'android')
    return (
      <Pressable
        accessibilityRole="button"
        accessibilityState={{ disabled: !!disabled }}
        disabled={disabled}
        onPress={onPress}
        android_ripple={{ color: colors.green + '24' }}
        style={[
          styles.action,
          compact && styles.compact,
          {
            minHeight: 48,
            overflow: 'hidden',
            borderRadius: compact ? 8 : 24,
            backgroundColor: primary ? (compact ? colors.pale : colors.green) : 'transparent',
            borderColor: danger ? colors.red : primary ? 'transparent' : colors.line,
            opacity: disabled ? 0.45 : 1,
            flexDirection: 'row',
            gap: 6,
          },
        ]}
      >
        {primary && compact && <Icon name="check" size={16} color={colors.green} />}
        <Text
          style={{
            color: danger
              ? colors.red
              : primary
                ? compact
                  ? colors.green
                  : colors.inverse
                : colors.ink,
            fontWeight: '600',
            fontSize: 13,
          }}
        >
          {title}
        </Text>
      </Pressable>
    )
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={{ opacity: disabled ? 0.45 : 1 }}
    >
      <GlassSurface
        interactive
        colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
        variant={primary ? 'selection' : 'control'}
        style={[
          styles.action,
          compact && styles.compact,
          { borderColor: danger ? colors.red : primary ? colors.green : colors.line },
        ]}
      >
        <Text
          style={{
            color: danger ? colors.red : primary ? colors.green : colors.ink,
            fontWeight: '600',
            fontSize: 13,
          }}
        >
          {title}
        </Text>
      </GlassSurface>
    </Pressable>
  )
}
function Field({ label, colors, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        placeholderTextColor={colors.muted}
        {...props}
        style={[
          styles.input,
          { color: colors.ink, borderColor: colors.line, backgroundColor: colors.paper },
          props.multiline && { minHeight: 115, textAlignVertical: 'top' },
          props.style,
        ]}
      />
    </View>
  )
}
function DateShortcuts({ value, onChange, colors }) {
  return (
    <View style={styles.actions}>
      <Action
        compact
        title="Today"
        colors={colors}
        primary={value === localDate()}
        onPress={() => onChange(localDate())}
      />
      <Action
        compact
        title="Yesterday"
        colors={colors}
        primary={value === yesterday()}
        onPress={() => onChange(yesterday())}
      />
    </View>
  )
}

// All capture paths produce the same editable, stable-ID drafts. Drafts stay
// outside financial totals until the owner explicitly records the expenses.
export default function ExpenseCapture({
  userId,
  open,
  onOpenChange,
  categories,
  transactions = [],
  currency = 'GHS',
  colors,
  onSaved,
  resetVersion = 0,
  wallets = [],
  epoch = 0,
  onQueue,
}) {
  const insets = usePlatformInsets()
  const [tab, setTab] = useState('quick')
  const [rows, setRows] = useState(() => [newExpenseDraft()])
  const [text, setText] = useState('')
  const [referenceDate, setReferenceDate] = useState(localDate())
  const [preferences, setPreferences] = useState(DEFAULT_PREFERENCES)
  const [preferencesReady, setPreferencesReady] = useState(false)
  const [reminderTime, setReminderTime] = useState('20:00')
  const [inbox, setInbox] = useState([])
  const [draftId, setDraftId] = useState(null)
  const [draftEpoch, setDraftEpoch] = useState(epoch)
  const [payment, setPayment] = useState(() => newExpenseDraft())
  const [draftName, setDraftName] = useState('')
  const [source, setSource] = useState({ kind: 'manual' })
  const [documentItems, setDocumentItems] = useState([])
  const [documentMode, setDocumentMode] = useState('total')
  const [warnings, setWarnings] = useState([])
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [draggingSheet, setDraggingSheet] = useState(false)
  const { height: windowHeight } = useWindowDimensions()
  const sheetHeight = useRef(new Animated.Value(windowHeight * 0.7)).current
  const dragStart = useRef(windowHeight * 0.7)
  const currentHeight = useRef(windowHeight * 0.7)
  const [expanded, setExpanded] = useState(false)
  const collapsedHeight = windowHeight * 0.7
  const expandedHeight = windowHeight * 0.94
  useEffect(() => {
    if (!open) return
    sheetHeight.stopAnimation()
    currentHeight.current = collapsedHeight
    sheetHeight.setValue(collapsedHeight)
    setExpanded(false)
    setDraggingSheet(false)
  }, [open, collapsedHeight, sheetHeight])
  function snapSheet(expand) {
    const target = expand ? expandedHeight : collapsedHeight
    setExpanded(expand)
    currentHeight.current = target
    Animated.spring(sheetHeight, {
      toValue: target,
      useNativeDriver: false,
      tension: 110,
      friction: 19,
    }).start()
  }
  const dragResponder = PanResponder.create({
    onStartShouldSetPanResponder: () => !busy,
    onMoveShouldSetPanResponder: (_, gesture) =>
      !busy && Math.abs(gesture.dy) > 5 && Math.abs(gesture.dy) > Math.abs(gesture.dx),
    onPanResponderGrant: () => {
      setDraggingSheet(true)
      Keyboard.dismiss()
      sheetHeight.stopAnimation((value) => {
        dragStart.current = value
        currentHeight.current = value
      })
    },
    onPanResponderMove: (_, gesture) => {
      const next = Math.max(0, Math.min(expandedHeight, dragStart.current - gesture.dy))
      currentHeight.current = next
      sheetHeight.setValue(next)
    },
    onPanResponderRelease: (_, gesture) => {
      setDraggingSheet(false)
      if (currentHeight.current < collapsedHeight * 0.55 || (gesture.dy > 50 && gesture.vy > 0.9)) {
        if (hasContent(rows) || text.trim()) {
          snapSheet(false)
          close()
        } else
          Animated.timing(sheetHeight, { toValue: 0, duration: 180, useNativeDriver: false }).start(
            ({ finished }) => {
              if (finished) onOpenChange(false)
            },
          )
        return
      }
      snapSheet(
        gesture.dy < -25 || gesture.vy < -0.45
          ? true
          : gesture.dy > 25 || gesture.vy > 0.45
            ? false
            : currentHeight.current > (collapsedHeight + expandedHeight) / 2,
      )
    },
    onPanResponderTerminate: () => {
      setDraggingSheet(false)
      snapSheet(expanded)
    },
  })
  const [listening, setListening] = useState(false)
  const [duplicatesAccepted, setDuplicatesAccepted] = useState(false)
  const [reminderDue, setReminderDue] = useState(false)
  const [importHeaders, setImportHeaders] = useState([])
  const [columnMap, setColumnMap] = useState({})
  const liveUser = useRef(userId)
  const working = useRef(false)
  const speech = useRef(null)
  const openRef = useRef(onOpenChange)
  openRef.current = onOpenChange
  liveUser.current = userId
  const expenseCategories = categories.filter((category) => category.type === 'expense')
  const validation = validateExpenseDrafts(rows, { categories })
  const duplicates = findExpenseDuplicates(rows, transactions)
  const duplicateIds = new Set(
    duplicates.map((item) => (typeof item === 'string' ? item : item.id)),
  )
  const documentTotal = source.total == null ? null : Number(source.total)
  const documentMismatch =
    documentTotal != null && Math.round(validation.total * 100) !== Math.round(documentTotal * 100)
  const isDocument = source.kind === 'receipt' || source.kind === 'invoice'
  const canRecord =
    rows.length > 0 &&
    !validation.errors.length &&
    (!isDocument || (source.paid === true && !documentMismatch && !Number(source.paidTotal))) &&
    (!duplicates.length || duplicatesAccepted)
  const paymentValidation = validateExpenseDrafts([payment], { categories })

  const refreshInbox = useCallback(async () => {
    const owner = userId
    const saved = await listCaptureDrafts(supabase, owner)
    if (liveUser.current === owner) setInbox(saved)
    return saved
  }, [userId])

  useEffect(() => {
    let active = true
    setRows([newExpenseDraft()])
    setText('')
    setSource({ kind: 'manual' })
    setDocumentItems([])
    setInbox([])
    setDraftId(null)
    setDraftEpoch(epoch)
    setPayment(newExpenseDraft())
    setDraftName('')
    setWarnings([])
    setError('')
    setMessage('')
    setPreferences(DEFAULT_PREFERENCES)
    setPreferencesReady(false)
    setReminderDue(false)
    getCapturePreferences(supabase, userId)
      .then((saved) => {
        if (!active) return
        setPreferences(saved)
        setReminderTime(saved.reminderTime)
        setPreferencesReady(true)
      })
      .catch((loadError) => {
        if (active) setError(errorText(loadError))
      })
    refreshInbox().catch(() => {})
    return () => {
      active = false
      speech.current?.abort()
      clearCaptureReminders().catch(() => {})
    }
  }, [userId, resetVersion, refreshInbox])

  useEffect(() => {
    if (!preferencesReady) return undefined
    configureCaptureReminder(userId, preferences).catch((reminderError) =>
      setError(errorText(reminderError)),
    )
    const unsubscribe = subscribeCaptureReminder(userId, () => {
      setTab('quick')
      openRef.current(true)
    })
    const check = () => {
      const now = new Date()
      let dismissed = false
      try {
        dismissed = localStorage.getItem(`spendwise.capture.dismissed.${userId}`) === localDate()
      } catch {}
      setReminderDue(
        preferences.reminderEnabled &&
          !dismissed &&
          `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}` >=
            preferences.reminderTime,
      )
    }
    check()
    const interval = setInterval(check, 30_000)
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') check()
    })
    return () => {
      unsubscribe()
      clearInterval(interval)
      subscription.remove()
    }
  }, [userId, preferences, preferencesReady])

  useEffect(() => {
    setDuplicatesAccepted(false)
  }, [rows])
  useEffect(() => {
    if (!hasContent(rows) && !draftId) setDraftEpoch(epoch)
  }, [epoch, draftId, rows])
  useEffect(() => {
    if (open) refreshInbox().catch(() => {})
    else speech.current?.abort()
  }, [open, refreshInbox])

  function patch(id, field, value) {
    setRows((current) => current.map((row) => (row.id === id ? { ...row, [field]: value } : row)))
    setError('')
    setMessage('')
  }
  function clear() {
    setRows([newExpenseDraft({ transactionDate: referenceDate, walletId: wallets[0]?.id || '' })])
    setDraftId(null)
    setDraftEpoch(epoch)
    setPayment(newExpenseDraft())
    setDraftName('')
    setSource({ kind: 'manual' })
    setDocumentItems([])
    setText('')
    setWarnings([])
    setMessage('')
    setError('')
  }
  async function run(action) {
    if (working.current) return
    const owner = userId
    working.current = true
    setBusy(true)
    setError('')
    setMessage('')
    try {
      await action(owner)
    } catch (actionError) {
      if (liveUser.current === owner) setError(errorText(actionError))
    } finally {
      working.current = false
      if (liveUser.current === owner) setBusy(false)
    }
  }
  async function storeDraft(owner = userId) {
    const saved = await saveCaptureDraft(supabase, owner, {
      id: draftId || newExpenseDraft().id,
      epoch: draftEpoch,
      name:
        draftName.trim() ||
        source.merchant ||
        rows.find((row) => row.description)?.description ||
        `Expenses ${localDate()}`,
      rows,
      source,
    })
    if (liveUser.current !== owner) return
    setDraftId(saved.id)
    setMessage('Draft saved in your inbox. It has not been added to spending.')
    await refreshInbox()
    return saved
  }
  function close() {
    if (busy) return
    if (!hasContent(rows) && !text.trim()) {
      onOpenChange(false)
      return
    }
    Alert.alert('Keep these expenses?', 'Save a draft to finish later, or discard this entry.', [
      { text: 'Keep editing', style: 'cancel' },
      {
        text: 'Discard',
        style: 'destructive',
        onPress: () => {
          clear()
          onOpenChange(false)
        },
      },
      {
        text: 'Save draft',
        onPress: () =>
          run(async (owner) => {
            await storeDraft(owner)
            if (liveUser.current === owner) {
              clear()
              onOpenChange(false)
            }
          }),
      },
    ])
  }
  function applyRows(nextRows, nextWarnings = [], kind = 'manual') {
    if (!nextRows.length) {
      setError(
        nextWarnings.join(' ') ||
          'No expenses were found. Try one expense per line, such as “Lunch 30”.',
      )
      setWarnings(nextWarnings)
      return
    }
    setRows(nextRows.map((row) => ({ ...row, walletId: row.walletId || wallets[0]?.id || '' })))
    setDraftEpoch(epoch)
    setWarnings(nextWarnings)
    setSource({ kind })
    setDraftId(null)
    setDocumentItems([])
    setMessage('Review the dates, amounts, and categories before saving.')
    setError('')
  }
  function parseText() {
    try {
      const result = parseExpenseText(text, { categories, referenceDate, currency })
      applyRows(result.rows, result.warnings, 'text')
    } catch (parseError) {
      setError(errorText(parseError))
    }
  }
  function parseImport() {
    try {
      const result = parseExpenseImport(text, {
        categories,
        referenceDate,
        currency,
        ...(Object.keys(columnMap).length ? { columnMap } : {}),
      })
      setImportHeaders(result.headers || [])
      applyRows(result.rows, result.warnings)
    } catch (parseError) {
      setError(errorText(parseError))
    }
  }
  function dictate() {
    const Recognition = globalThis.SpeechRecognition || globalThis.webkitSpeechRecognition
    if (Platform.OS !== 'web' || !Recognition) {
      Alert.alert(
        'Speak with your keyboard',
        'Tap the expense description box, then use the microphone on your phone’s keyboard to dictate several expenses. Review the transcribed text, then tap Find expenses.',
      )
      return
    }
    if (listening) {
      speech.current?.stop()
      return
    }
    const recognizer = new Recognition()
    recognizer.lang = 'en-GH'
    recognizer.interimResults = false
    recognizer.onresult = (event) =>
      setText((current) => `${current.trim()} ${event.results[0][0].transcript}`.trim())
    recognizer.onerror = () => {
      setListening(false)
      setError('Could not hear the expenses. Try again or type them instead.')
    }
    recognizer.onend = () => setListening(false)
    speech.current = recognizer
    try {
      recognizer.start()
      setListening(true)
    } catch {
      setError('Microphone access is unavailable. You can type expenses in the box.')
    }
  }
  function applyDocument(extracted, mode = 'total') {
    const total = extracted.total == null ? null : Number(extracted.total)
    const date = extracted.date || referenceDate
    const items = extracted.items || []
    let next
    if (mode === 'total' || !items.length)
      next = [
        newExpenseDraft({
          amount: total == null ? '' : total.toFixed(2),
          description: extracted.merchant || 'Receipt purchase',
          transactionDate: date,
        }),
      ]
    else {
      const sum = items.reduce((value, item) => value + Math.round(Number(item.amount) * 100), 0)
      const target = Math.round((total == null ? sum / 100 : total) * 100)
      let allocated = 0
      next = items.map((item, index) => {
        const cents =
          index === items.length - 1
            ? target - allocated
            : sum > 0
              ? Math.round((Math.round(Number(item.amount) * 100) / sum) * target)
              : 0
        allocated += cents
        const suggestion = parseExpenseText(
          `${item.description} ${Math.max(0, cents / 100).toFixed(2)}`,
          { categories, referenceDate: date, currency },
        ).rows[0]
        return newExpenseDraft({
          amount: cents > 0 ? (cents / 100).toFixed(2) : '',
          description: item.description,
          transactionDate: date,
          categoryId: suggestion?.categoryId || '',
        })
      })
    }
    setRows(next.map((row) => ({ ...row, walletId: wallets[0]?.id || '' })))
    setDocumentMode(mode)
    setDraftId(null)
    setDraftEpoch(epoch)
  }
  async function extract(base64, mimeType, owner) {
    const extracted = await extractExpenseDocument(supabase, { base64, mimeType, currency })
    if (liveUser.current !== owner) return
    if (extracted.currency && extracted.currency !== currency)
      throw new Error(
        `This document uses ${extracted.currency}. Enter converted amounts manually in ${currency} before recording it.`,
      )
    const metadata = {
      kind: 'receipt',
      merchant: extracted.merchant,
      date: extracted.date || referenceDate,
      total: extracted.total,
      tax: extracted.tax,
      fees: extracted.fees,
      discount: extracted.discount,
      paid: null,
    }
    setSource(metadata)
    setDocumentItems(extracted.items || [])
    setWarnings(extracted.warnings || [])
    setDraftName(extracted.merchant || 'Receipt')
    applyDocument(extracted)
    setMessage('Check the extracted details and confirm whether this purchase is fully paid.')
  }
  function pickImage(camera = false) {
    run(async (owner) => {
      let ImagePicker
      try {
        ImagePicker = await import('expo-image-picker')
      } catch {
        throw new Error(
          'Receipt photos need the latest installed SpendWise build. Update the app, or use typed entry for now.',
        )
      }
      if (camera) {
        const permission = await ImagePicker.requestCameraPermissionsAsync()
        if (!permission.granted)
          throw new Error('Allow camera access to photograph a receipt, or choose a file instead.')
      }
      const result = await (
        camera ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync
      )({ mediaTypes: ['images'], base64: true, quality: 0.8, allowsEditing: false })
      if (result.canceled || liveUser.current !== owner) return
      const asset = result.assets[0]
      if (!asset.base64)
        throw new Error('Could not read this photo. Try uploading the image as a file.')
      const mimeType =
        asset.mimeType ||
        (/\.png$/i.test(asset.uri)
          ? 'image/png'
          : /\.webp$/i.test(asset.uri)
            ? 'image/webp'
            : 'image/jpeg')
      await extract(asset.base64, mimeType, owner)
    })
  }
  function pickFile(asImport = false) {
    run(async (owner) => {
      const result = await DocumentPicker.getDocumentAsync({
        type: asImport
          ? ['text/csv', 'text/tab-separated-values', 'text/plain', 'application/vnd.ms-excel']
          : ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (result.canceled || liveUser.current !== owner) return
      const asset = result.assets[0]
      if (asset.size > (asImport ? 1 : 8) * 1024 * 1024)
        throw new Error(`Choose a file smaller than ${asImport ? '1' : '8'} MB.`)
      if (asImport) {
        const contents =
          Platform.OS === 'web' && asset.file
            ? await asset.file.text()
            : await new File(asset.uri).text()
        if (liveUser.current !== owner) return
        setText(contents)
        setColumnMap({})
        setImportHeaders([])
        setMessage('File loaded. Tap Preview import to review its expenses.')
      } else {
        let base64
        if (Platform.OS === 'web') {
          base64 = await new Promise((resolve, reject) => {
            const reader = new FileReader()
            reader.onload = () => resolve(String(reader.result).split(',')[1])
            reader.onerror = reject
            if (asset.file) reader.readAsDataURL(asset.file)
            else
              fetch(asset.uri)
                .then((response) => response.blob())
                .then((blob) => reader.readAsDataURL(blob))
                .catch(reject)
          })
        } else base64 = await new File(asset.uri).base64()
        await extract(
          base64,
          asset.mimeType || (/\.pdf$/i.test(asset.name) ? 'application/pdf' : 'image/jpeg'),
          owner,
        )
      }
    })
  }
  async function record(owner, another) {
    if (!canRecord)
      throw new Error('Check the highlighted fields and document payment details before saving.')
    await saveExpenseBatch(supabase, owner, rows, { epoch: draftEpoch })
    if (draftId) await deleteCaptureDraft(supabase, owner, draftId)
    if (liveUser.current !== owner) return
    const count = rows.length
    clear()
    setMessage(`${count} expense${count === 1 ? '' : 's'} saved.`)
    await refreshInbox()
    await onSaved?.()
    if (!another) onOpenChange(false)
  }
  function template() {
    run(async (owner) => {
      const row = rows[0]
      if (!row || rows.length !== 1 || validation.errors.length)
        throw new Error('Enter one complete expense before saving a shortcut.')
      const item = {
        id: newExpenseDraft().id,
        label:
          row.description ||
          expenseCategories.find((category) => category.id === row.categoryId)?.name ||
          'Expense',
        amount: String(row.amount),
        categoryId: row.categoryId,
        description: row.description || '',
        walletId: row.walletId || '',
      }
      const saved = await saveCapturePreferences(supabase, owner, {
        ...preferences,
        templates: [item, ...preferences.templates].slice(0, 12),
      })
      if (liveUser.current === owner) {
        setPreferences(saved)
        setPreferencesReady(true)
        setMessage('Shortcut saved.')
      }
    })
  }
  function updateReminder(enabled) {
    run(async (owner) => {
      if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(reminderTime))
        throw new Error('Enter a valid reminder time, such as 20:00.')
      if (enabled) await requestCaptureNotificationPermission()
      const saved = await saveCapturePreferences(supabase, owner, {
        ...preferences,
        reminderEnabled: enabled,
        reminderTime,
      })
      if (liveUser.current !== owner) return
      setPreferences(saved)
      setPreferencesReady(true)
      setMessage(
        enabled
          ? `Daily reminder set for ${reminderTime} on this device.`
          : 'Daily reminder turned off.',
      )
    })
  }
  function loadDraft(draft) {
    setRows(draft.rows.map((row) => newExpenseDraft(row)))
    setSource(draft.source || { kind: 'manual' })
    setDraftId(draft.id)
    setDraftEpoch(draft.epoch)
    setPayment(
      newExpenseDraft({
        description: `${draft.name} payment`,
        walletId: wallets[0]?.id || '',
        categoryId: draft.rows[0]?.categoryId || '',
      }),
    )
    setDraftName(draft.name)
    setText('')
    setWarnings([])
    setDocumentItems([])
    setError('')
    setMessage('Draft opened. Review the details before recording expenses.')
    setTab(
      draft.source?.kind === 'receipt' || draft.source?.kind === 'invoice' ? 'receipt' : 'multiple',
    )
  }
  function payInvoice() {
    run(async (owner) => {
      if (paymentValidation.errors.length || !draftId)
        throw new Error(
          'Save the invoice draft, then enter a valid payment amount, date, and category.',
        )
      const result = await recordCaptureInvoicePayment(supabase, owner, {
        draftId,
        rows: [payment],
        epoch: draftEpoch,
      })
      if (liveUser.current !== owner) return
      const savedDrafts = await refreshInbox()
      const latest = savedDrafts.find((draft) => draft.id === draftId)
      if (liveUser.current !== owner) return
      setSource(
        latest?.source || {
          ...source,
          paidTotal: result.paidTotal,
          paid: Number(result.paidTotal) >= Number(source.total),
        },
      )
      setPayment(
        newExpenseDraft({
          description: `${draftName || source.merchant || 'Invoice'} payment`,
          walletId: payment.walletId,
          categoryId: payment.categoryId,
        }),
      )
      setMessage(`Payment saved. Total paid: ${money(result.paidTotal, currency)}.`)
      await onSaved?.()
    })
  }
  function dismissReminder() {
    try {
      localStorage.setItem(`spendwise.capture.dismissed.${userId}`, localDate())
    } catch {}
    setReminderDue(false)
  }

  return (
    <>
      {reminderDue && !open && (
        <View style={[styles.catchup, { backgroundColor: colors.pale, borderColor: colors.line }]}>
          <Text style={[styles.subtitle, { color: colors.ink }]}>Anything to add today?</Text>
          <Text style={[styles.copy, { color: colors.muted }]}>
            A quick review can help keep your spending up to date.
          </Text>
          <View style={styles.actions}>
            <Action
              title="Review today"
              compact
              primary
              colors={colors}
              onPress={() => {
                setTab('quick')
                onOpenChange(true)
                dismissReminder()
              }}
            />
            <Action title="Dismiss" compact colors={colors} onPress={dismissReminder} />
          </View>
        </View>
      )}
      <Modal
        visible={open}
        animationType="slide"
        transparent
        statusBarTranslucent={Platform.OS === 'android'}
        navigationBarTranslucent={Platform.OS === 'android'}
        onRequestClose={close}
      >
        <KeyboardAvoidingView
          style={{ flex: 1, justifyContent: 'flex-end', alignItems: 'center' }}
          behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        >
          <Pressable
            accessibilityLabel="Close expense entry"
            disabled={busy}
            onPress={close}
            style={{
              position: 'absolute',
              top: 0,
              right: 0,
              bottom: 0,
              left: 0,
              backgroundColor: 'rgba(10,25,17,0.4)',
            }}
          />
          <Animated.View style={{ width: '100%', maxWidth: 640, height: sheetHeight }}>
            <GlassSurface
              colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
              effectStyle={draggingSheet ? 'clear' : 'regular'}
              intensity={draggingSheet ? 20 : 64}
              style={{
                flex: 1,
                borderRadius: 28,
                borderBottomLeftRadius: 0,
                borderBottomRightRadius: 0,
                paddingBottom: 25 + insets.bottom,
              }}
            >
              <View
                {...dragResponder.panHandlers}
                accessible
                accessibilityRole="button"
                accessibilityLabel={expanded ? 'Collapse expense sheet' : 'Expand expense sheet'}
                accessibilityHint="Drag up to expand. Drag down to collapse, then dismiss."
                onAccessibilityTap={() => snapSheet(!expanded)}
                style={{ alignItems: 'center', justifyContent: 'center', height: 37 }}
              >
                <View
                  style={{ width: 35, height: 4, borderRadius: 4, backgroundColor: colors.line }}
                />
              </View>
              <View
                style={[
                  styles.header,
                  { borderBottomWidth: 0, paddingHorizontal: 25, paddingBottom: 8 },
                ]}
              >
                <View style={{ flex: 1 }}>
                  <Text
                    style={{
                      color: colors.green,
                      fontSize: 10,
                      fontWeight: '600',
                      letterSpacing: 1.3,
                      marginBottom: 8,
                    }}
                  >
                    YOUR EVERYDAY SPENDING
                  </Text>
                  <Text
                    accessibilityRole="header"
                    style={[
                      styles.title,
                      { fontFamily: FONT_FAMILY.heading, letterSpacing: -0.8, color: colors.ink },
                    ]}
                  >
                    Add expenses
                  </Text>
                  <Text
                    style={[styles.copy, { color: colors.muted, marginTop: 8, marginBottom: 0 }]}
                  >
                    A little detail. A clearer picture.
                  </Text>
                </View>
                <Pressable
                  accessibilityRole="button"
                  accessibilityLabel="Close expense entry"
                  disabled={busy}
                  onPress={close}
                >
                  <GlassSurface
                    colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
                    interactive
                    effectStyle="clear"
                    style={{
                      width: 44,
                      height: 44,
                      borderRadius: 22,
                      alignItems: 'center',
                      justifyContent: 'center',
                    }}
                  >
                    <Icon name="close" size={20} color={colors.muted} />
                  </GlassSurface>
                </Pressable>
              </View>
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                style={styles.tabs}
                contentContainerStyle={[styles.tabContent, { paddingHorizontal: 25 }]}
              >
                {TABS.map(([key, label]) => (
                  <Action
                    key={key}
                    title={label}
                    compact
                    primary={tab === key}
                    colors={colors}
                    disabled={busy}
                    onPress={() => {
                      setTab(key)
                      setError('')
                      setMessage('')
                    }}
                  />
                ))}
              </ScrollView>
              <ScrollView
                style={styles.body}
                contentContainerStyle={styles.bodyContent}
                keyboardShouldPersistTaps="handled"
              >
                {!!error && (
                  <Text
                    accessibilityRole="alert"
                    style={[styles.notice, { color: colors.red, backgroundColor: colors.paper }]}
                  >
                    {error}
                  </Text>
                )}
                {!!message && (
                  <Text
                    accessibilityRole="alert"
                    style={[styles.notice, { color: colors.green, backgroundColor: colors.pale }]}
                  >
                    {message}
                  </Text>
                )}
                {busy && <ActivityIndicator accessibilityLabel="Working" color={colors.green} />}
                {(tab === 'quick' || tab === 'multiple') && (
                  <>
                    {tab === 'quick' && (
                      <>
                        {!!preferences.templates.length && (
                          <>
                            <Text style={[styles.subtitle, { color: colors.ink }]}>
                              Your shortcuts
                            </Text>
                            <View style={styles.actions}>
                              {preferences.templates.map((item) => (
                                <View key={item.id} style={styles.shortcut}>
                                  <Action
                                    compact
                                    title={`${item.label} · ${money(item.amount, currency)}`}
                                    colors={colors}
                                    disabled={busy}
                                    onPress={() => {
                                      clear()
                                      setRows([
                                        newExpenseDraft({
                                          ...item,
                                          id: newExpenseDraft().id,
                                          transactionDate: localDate(),
                                        }),
                                      ])
                                    }}
                                  />
                                  <Pressable
                                    accessibilityRole="button"
                                    accessibilityLabel={`Remove ${item.label} shortcut`}
                                    onPress={() =>
                                      run(async (owner) => {
                                        const saved = await saveCapturePreferences(
                                          supabase,
                                          owner,
                                          {
                                            ...preferences,
                                            templates: preferences.templates.filter(
                                              (candidate) => candidate.id !== item.id,
                                            ),
                                          },
                                        )
                                        if (liveUser.current === owner) setPreferences(saved)
                                      })
                                    }
                                  >
                                    <Text style={{ color: colors.red, padding: 10 }}>×</Text>
                                  </Pressable>
                                </View>
                              ))}
                            </View>
                          </>
                        )}
                        {!!transactions.filter((row) => row.type === 'expense').length && (
                          <>
                            <Text style={[styles.subtitle, { color: colors.ink }]}>
                              Repeat a recent expense
                            </Text>
                            <ScrollView horizontal contentContainerStyle={styles.actions}>
                              {transactions
                                .filter((row) => row.type === 'expense')
                                .slice(0, 5)
                                .map((item) => (
                                  <Action
                                    key={item.id}
                                    compact
                                    title={`${item.description || item.category?.name || 'Expense'} · ${money(item.amount, currency)}`}
                                    colors={colors}
                                    onPress={() => {
                                      clear()
                                      setRows([
                                        newExpenseDraft({
                                          amount: String(item.amount),
                                          description: item.description || '',
                                          categoryId: item.category_id,
                                          walletId: item.wallet_id || '',
                                          transactionDate: localDate(),
                                        }),
                                      ])
                                    }}
                                  />
                                ))}
                            </ScrollView>
                          </>
                        )}
                      </>
                    )}
                    {tab === 'multiple' && (
                      <>
                        <Text style={[styles.copy, { color: colors.muted }]}>
                          Add rows below, paste spreadsheet cells, or import a CSV. Each row becomes
                          one expense.
                        </Text>
                        <Field
                          label="Paste CSV or spreadsheet rows"
                          colors={colors}
                          value={text}
                          onChangeText={setText}
                          multiline
                          placeholder={'Date,Description,Category,Amount\n2026-11-05,Lunch,Food,30'}
                          autoCapitalize="none"
                        />
                        <View style={styles.actions}>
                          <Action
                            title="Choose CSV file"
                            colors={colors}
                            compact
                            disabled={busy}
                            onPress={() => pickFile(true)}
                          />
                          <Action
                            title="Preview import"
                            colors={colors}
                            compact
                            disabled={busy || !text.trim()}
                            onPress={parseImport}
                          />
                        </View>
                        {!!importHeaders.length && (
                          <View style={[styles.mapping, { borderColor: colors.line }]}>
                            <Text style={[styles.subtitle, { color: colors.ink }]}>
                              Map columns if needed
                            </Text>
                            {[
                              ['description', 'Description'],
                              ['amount', 'Amount'],
                              ['transactionDate', 'Date'],
                              ['categoryId', 'Category'],
                            ].map(([key, label]) => (
                              <View key={key}>
                                <Text style={[styles.label, { color: colors.muted }]}>{label}</Text>
                                <ScrollView horizontal contentContainerStyle={styles.actions}>
                                  {importHeaders.map((header) => (
                                    <Action
                                      compact
                                      key={header}
                                      title={header}
                                      colors={colors}
                                      primary={columnMap[key] === header}
                                      onPress={() =>
                                        setColumnMap((current) => ({ ...current, [key]: header }))
                                      }
                                    />
                                  ))}
                                </ScrollView>
                              </View>
                            ))}
                            <Action
                              title="Apply column mapping"
                              colors={colors}
                              onPress={parseImport}
                            />
                          </View>
                        )}
                      </>
                    )}
                  </>
                )}
                {tab === 'write' && (
                  <>
                    <Text style={[styles.copy, { color: colors.muted }]}>
                      Describe several expenses in one message. On your phone, use the microphone on
                      your keyboard to dictate.
                    </Text>
                    <Field
                      label="Expenses to find"
                      colors={colors}
                      value={text}
                      onChangeText={setText}
                      multiline
                      placeholder="Yesterday I spent 30 cedis on lunch, 15 on transport, and 10 on data."
                    />
                    <Field
                      label="Reference date for today and yesterday"
                      colors={colors}
                      value={referenceDate}
                      onChangeText={setReferenceDate}
                      placeholder="YYYY-MM-DD"
                    />
                    <View style={styles.actions}>
                      <Action
                        title={listening ? 'Stop listening' : 'Speak expenses'}
                        colors={colors}
                        compact
                        disabled={busy}
                        onPress={dictate}
                      />
                      <Action
                        title="Find expenses"
                        colors={colors}
                        primary
                        compact
                        disabled={busy || !text.trim()}
                        onPress={parseText}
                      />
                    </View>
                  </>
                )}
                {tab === 'receipt' && (
                  <>
                    <Text style={[styles.copy, { color: colors.muted }]}>
                      Photograph a receipt or choose an image/PDF. You will review extracted details
                      before saving. Documents are processed to create drafts; original files are
                      not kept in your inbox.
                    </Text>
                    <View style={styles.actions}>
                      <Action
                        title="Take photo"
                        colors={colors}
                        compact
                        disabled={busy}
                        onPress={() => pickImage(true)}
                      />
                      <Action
                        title="Photo library"
                        colors={colors}
                        compact
                        disabled={busy}
                        onPress={() => pickImage()}
                      />
                      <Action
                        title="Choose PDF or image"
                        colors={colors}
                        compact
                        disabled={busy}
                        onPress={() => pickFile()}
                      />
                    </View>
                    {isDocument && (
                      <View style={[styles.mapping, { borderColor: colors.line }]}>
                        <Text style={[styles.subtitle, { color: colors.ink }]}>
                          {source.merchant || 'Document details'}
                        </Text>
                        <Field
                          label={`Document total (${currency})`}
                          colors={colors}
                          value={source.total == null ? '' : String(source.total)}
                          onChangeText={(value) =>
                            setSource((current) => ({
                              ...current,
                              total: value === '' ? null : value,
                            }))
                          }
                          keyboardType="decimal-pad"
                        />
                        <Text style={[styles.copy, { color: colors.muted }]}>
                          Tax {money(source.tax, currency)} · Fees {money(source.fees, currency)} ·
                          Discount {money(source.discount, currency)}
                        </Text>
                        {!!documentItems.length && (
                          <View style={styles.actions}>
                            <Action
                              title="One total"
                              colors={colors}
                              compact
                              primary={documentMode === 'total'}
                              onPress={() =>
                                applyDocument({ ...source, items: documentItems }, 'total')
                              }
                            />
                            <Action
                              title="Split by items"
                              colors={colors}
                              compact
                              primary={documentMode === 'split'}
                              onPress={() =>
                                applyDocument({ ...source, items: documentItems }, 'split')
                              }
                            />
                          </View>
                        )}
                        {documentMode === 'split' && (
                          <Text style={[styles.copy, { color: colors.muted }]}>
                            The final total, including tax, fees, and discounts, is shared
                            proportionally across items. Check every amount.
                          </Text>
                        )}
                        {!Number(source.paidTotal) && (
                          <View style={styles.actions}>
                            <Action
                              title="Paid in full"
                              colors={colors}
                              primary={source.paid === true}
                              compact
                              onPress={() => setSource((current) => ({ ...current, paid: true }))}
                            />
                            <Action
                              title="Unpaid or partly paid"
                              colors={colors}
                              primary={source.paid === false}
                              compact
                              onPress={() =>
                                setSource((current) => ({
                                  ...current,
                                  kind: 'invoice',
                                  paid: false,
                                }))
                              }
                            />
                          </View>
                        )}
                        {source.paid !== true && (
                          <Text style={[styles.copy, { color: colors.amber }]}>
                            Save this invoice as a draft, then record payments below. Each payment
                            is counted once; the unpaid amount stays outside spending totals.
                          </Text>
                        )}
                        {source.kind === 'invoice' && (
                          <>
                            <Text style={[styles.subtitle, { color: colors.ink }]}>
                              Paid {money(source.paidTotal, currency)} · Remaining{' '}
                              {money(
                                Math.max(0, Number(source.total) - Number(source.paidTotal || 0)),
                                currency,
                              )}
                            </Text>
                            {!draftId && (
                              <Text style={[styles.copy, { color: colors.muted }]}>
                                Save the draft to enable invoice payments.
                              </Text>
                            )}
                            {draftId && Number(source.paidTotal || 0) < Number(source.total) && (
                              <>
                                <Field
                                  label={`Payment amount (${currency})`}
                                  colors={colors}
                                  value={payment.amount}
                                  onChangeText={(value) =>
                                    setPayment((current) => ({ ...current, amount: value }))
                                  }
                                  keyboardType="decimal-pad"
                                  placeholder="0.00"
                                />
                                <Field
                                  label="Payment date (YYYY-MM-DD)"
                                  colors={colors}
                                  value={payment.transactionDate}
                                  onChangeText={(value) =>
                                    setPayment((current) => ({
                                      ...current,
                                      transactionDate: value,
                                    }))
                                  }
                                />
                                <Text style={[styles.label, { color: colors.ink }]}>
                                  Payment category
                                </Text>
                                <ScrollView horizontal contentContainerStyle={styles.actions}>
                                  {expenseCategories.map((category) => (
                                    <Action
                                      key={category.id}
                                      title={category.name}
                                      compact
                                      primary={payment.categoryId === category.id}
                                      colors={colors}
                                      onPress={() =>
                                        setPayment((current) => ({
                                          ...current,
                                          categoryId: category.id,
                                        }))
                                      }
                                    />
                                  ))}
                                </ScrollView>
                                {!!wallets.length && (
                                  <>
                                    <Text style={[styles.label, { color: colors.ink }]}>
                                      Payment wallet
                                    </Text>
                                    <ScrollView horizontal contentContainerStyle={styles.actions}>
                                      {wallets.map((wallet) => (
                                        <Action
                                          key={wallet.id}
                                          title={wallet.name}
                                          compact
                                          primary={payment.walletId === wallet.id}
                                          colors={colors}
                                          onPress={() =>
                                            setPayment((current) => ({
                                              ...current,
                                              walletId: wallet.id,
                                            }))
                                          }
                                        />
                                      ))}
                                    </ScrollView>
                                  </>
                                )}
                                <Action
                                  title="Record invoice payment"
                                  primary
                                  colors={colors}
                                  disabled={busy || paymentValidation.errors.length > 0}
                                  onPress={payInvoice}
                                />
                              </>
                            )}
                          </>
                        )}
                        {documentMismatch && (
                          <Text accessibilityRole="alert" style={{ color: colors.red }}>
                            The rows must add up to the document total before recording this
                            purchase.
                          </Text>
                        )}
                      </View>
                    )}
                  </>
                )}
                {tab === 'inbox' && (
                  <>
                    <Text style={[styles.copy, { color: colors.muted }]}>
                      Drafts are private to your account and are excluded from spending totals.
                    </Text>
                    {!inbox.length && (
                      <Text style={[styles.notice, { color: colors.muted }]}>
                        Your draft inbox is empty.
                      </Text>
                    )}
                    {inbox.map((draft) => (
                      <View key={draft.id} style={[styles.rowCard, { borderColor: colors.line }]}>
                        <Text style={[styles.subtitle, { color: colors.ink }]}>{draft.name}</Text>
                        <Text style={[styles.copy, { color: colors.muted }]}>
                          {draft.rows.length} item{draft.rows.length === 1 ? '' : 's'} ·{' '}
                          {draft.source?.paid === false ? 'Unpaid invoice' : 'To review'}
                        </Text>
                        <View style={styles.actions}>
                          <Action
                            title="Open draft"
                            colors={colors}
                            compact
                            disabled={busy}
                            onPress={() => loadDraft(draft)}
                          />
                          <Action
                            title="Delete"
                            danger
                            colors={colors}
                            compact
                            disabled={busy}
                            onPress={() =>
                              Alert.alert('Delete draft?', 'This will remove this saved draft.', [
                                { text: 'Cancel', style: 'cancel' },
                                {
                                  text: 'Delete',
                                  style: 'destructive',
                                  onPress: () =>
                                    run(async (owner) => {
                                      await deleteCaptureDraft(supabase, owner, draft.id)
                                      await refreshInbox()
                                      if (draftId === draft.id) clear()
                                    }),
                                },
                              ])
                            }
                          />
                        </View>
                      </View>
                    ))}
                  </>
                )}
                {tab === 'reminder' && (
                  <>
                    <Text style={[styles.subtitle, { color: colors.ink }]}>
                      Your daily check-in
                    </Text>
                    <Text style={[styles.copy, { color: colors.muted }]}>
                      Choose an optional time to review your day. Reminders do not assume that you
                      spent money. Device notifications use a general message with no amounts or
                      account details.
                    </Text>
                    <Field
                      label="Reminder time (24-hour HH:MM)"
                      colors={colors}
                      value={reminderTime}
                      onChangeText={setReminderTime}
                      placeholder="20:00"
                      autoCapitalize="none"
                      maxLength={5}
                    />
                    <View style={styles.preference}>
                      <Text style={[styles.label, { color: colors.ink }]}>Daily reminder</Text>
                      <Switch
                        accessibilityLabel="Enable daily expense reminder"
                        value={preferences.reminderEnabled}
                        disabled={busy || Platform.OS === 'web'}
                        onValueChange={updateReminder}
                        trackColor={{ false: colors.line, true: colors.green }}
                      />
                    </View>
                    {Platform.OS === 'web' && (
                      <Text style={[styles.copy, { color: colors.muted }]}>
                        Device reminders are available in the iOS and Android app. This web preview
                        can show a check-in while open.
                      </Text>
                    )}
                    <Action
                      title="Save reminder time"
                      colors={colors}
                      disabled={busy}
                      onPress={() => updateReminder(preferences.reminderEnabled)}
                    />
                  </>
                )}
                {tab !== 'inbox' && tab !== 'reminder' && (
                  <>
                    {warnings.map((warning, index) => (
                      <Text
                        key={`${index}:${warning}`}
                        style={[
                          styles.notice,
                          { backgroundColor: colors.paper, color: colors.amber },
                        ]}
                      >
                        {warning}
                      </Text>
                    ))}
                    <Text style={[styles.subtitle, { color: colors.ink, marginTop: 18 }]}>
                      Review {rows.length === 1 ? 'expense' : `${rows.length} expenses`}
                    </Text>
                    {rows.map((row, index) => (
                      <GlassSurface
                        variant="card"
                        colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
                        key={row.id}
                        style={[
                          styles.rowCard,
                          {
                            borderWidth: 0,
                            borderRadius: 22,
                            padding: 21,
                            borderColor: duplicateIds.has(row.id) ? colors.amber : colors.line,
                          },
                        ]}
                      >
                        <View style={styles.rowHeading}>
                          <Text style={[styles.label, { color: colors.muted }]}>
                            EXPENSE {index + 1}
                          </Text>
                          {rows.length > 1 && (
                            <Action
                              compact
                              title="Remove"
                              danger
                              colors={colors}
                              disabled={busy}
                              onPress={() =>
                                setRows((current) => current.filter((item) => item.id !== row.id))
                              }
                            />
                          )}
                        </View>
                        <Field
                          label={`Amount (${currency})`}
                          colors={colors}
                          value={String(row.amount || '')}
                          onChangeText={(value) => patch(row.id, 'amount', value)}
                          keyboardType="decimal-pad"
                          placeholder="0.00"
                          editable={!busy}
                          autoFocus={tab === 'quick' && index === 0}
                        />
                        <Text style={[styles.label, { color: colors.ink }]}>Category</Text>
                        <ScrollView horizontal contentContainerStyle={styles.actions}>
                          {expenseCategories.map((category) => (
                            <Action
                              key={category.id}
                              title={category.name}
                              compact
                              primary={row.categoryId === category.id}
                              colors={colors}
                              disabled={busy}
                              onPress={() => patch(row.id, 'categoryId', category.id)}
                            />
                          ))}
                        </ScrollView>
                        {!expenseCategories.length && (
                          <Text style={{ color: colors.red }}>
                            Add an expense category before recording expenses.
                          </Text>
                        )}
                        {!!wallets.length && (
                          <>
                            <Text style={[styles.label, { color: colors.ink }]}>Wallet</Text>
                            <ScrollView horizontal contentContainerStyle={styles.actions}>
                              {wallets.map((wallet) => (
                                <Action
                                  key={wallet.id}
                                  title={wallet.name}
                                  compact
                                  primary={row.walletId === wallet.id}
                                  colors={colors}
                                  disabled={busy}
                                  onPress={() => patch(row.id, 'walletId', wallet.id)}
                                />
                              ))}
                            </ScrollView>
                          </>
                        )}
                        <Field
                          label="Date (YYYY-MM-DD)"
                          colors={colors}
                          value={row.transactionDate}
                          onChangeText={(value) => patch(row.id, 'transactionDate', value)}
                          placeholder="YYYY-MM-DD"
                          editable={!busy}
                        />
                        <DateShortcuts
                          colors={colors}
                          value={row.transactionDate}
                          onChange={(value) => patch(row.id, 'transactionDate', value)}
                        />
                        <Field
                          label="Description (optional)"
                          colors={colors}
                          value={row.description}
                          onChangeText={(value) => patch(row.id, 'description', value)}
                          placeholder="What was it for?"
                          maxLength={500}
                          editable={!busy}
                        />
                        {validation.errors
                          .filter((item) => item.id === row.id)
                          .map((item) => (
                            <Text
                              key={`${item.field}:${item.message}`}
                              style={{ color: colors.red, fontSize: 12, marginBottom: 6 }}
                            >
                              {item.message}
                            </Text>
                          ))}
                        {duplicateIds.has(row.id) && (
                          <Text style={{ color: colors.amber, fontSize: 12 }}>
                            Possible duplicate. Check whether this purchase is already recorded.
                          </Text>
                        )}
                      </GlassSurface>
                    ))}
                    <View style={styles.actions}>
                      <Action
                        title="＋ Add another row"
                        colors={colors}
                        compact
                        disabled={busy || rows.length >= 100}
                        onPress={() =>
                          setRows((current) => [
                            ...current,
                            newExpenseDraft({
                              transactionDate: current.at(-1)?.transactionDate || localDate(),
                              walletId: current.at(-1)?.walletId || wallets[0]?.id || '',
                            }),
                          ])
                        }
                      />
                      {rows.length === 1 && (
                        <Action
                          title="Save as shortcut"
                          colors={colors}
                          compact
                          disabled={busy || validation.errors.length > 0}
                          onPress={template}
                        />
                      )}
                    </View>
                    {!!duplicates.length && (
                      <Pressable
                        accessibilityRole="checkbox"
                        accessibilityState={{ checked: duplicatesAccepted }}
                        onPress={() => setDuplicatesAccepted((current) => !current)}
                        style={styles.confirm}
                      >
                        <Text style={{ color: colors.amber, fontWeight: '600' }}>
                          {duplicatesAccepted ? '☑' : '☐'} I reviewed the possible duplicates and
                          want to save these entries.
                        </Text>
                      </Pressable>
                    )}
                    <Field
                      label="Draft name (optional)"
                      colors={colors}
                      value={draftName}
                      onChangeText={setDraftName}
                      placeholder="e.g. Weekly catch-up"
                      maxLength={100}
                    />
                    <Text style={[styles.total, { color: colors.ink }]}>
                      Total · {money(validation.total, currency)}
                    </Text>
                    <View style={styles.actions}>
                      <Action
                        title="Save draft"
                        colors={colors}
                        disabled={busy || !hasContent(rows)}
                        onPress={() => run(storeDraft)}
                      />
                      <Action
                        title={
                          rows.length === 1 ? 'Save expense' : `Save all ${rows.length} expenses`
                        }
                        primary
                        colors={colors}
                        disabled={busy || !canRecord}
                        onPress={() => run((owner) => record(owner, false))}
                      />
                    </View>
                    {rows.length === 1 && (
                      <Action
                        title="Save and add another"
                        colors={colors}
                        disabled={busy || !canRecord}
                        onPress={() => run((owner) => record(owner, true))}
                      />
                    )}
                    {!!onQueue && (
                      <Action
                        title="Save offline to sync later"
                        colors={colors}
                        disabled={busy || !canRecord}
                        onPress={() =>
                          run(async (owner) => {
                            await onQueue(owner, rows, draftEpoch)
                            if (liveUser.current === owner) {
                              clear()
                              setMessage(
                                'Saved on this device. These expenses will be reviewed and synced when connected.',
                              )
                            }
                          })
                        }
                      />
                    )}
                  </>
                )}
              </ScrollView>
            </GlassSurface>
          </Animated.View>
        </KeyboardAvoidingView>
      </Modal>
    </>
  )
}

const styles = StyleSheet.create({
  safe: { flex: 1 },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    padding: 20,
    gap: 12,
    borderBottomWidth: 1,
  },
  title: { fontSize: 23, fontWeight: '600' },
  subtitle: { fontSize: 16, fontWeight: '600', marginBottom: 10 },
  copy: { fontSize: 13, lineHeight: 21, marginBottom: 12 },
  tabs: { flexGrow: 0, maxHeight: 68 },
  tabContent: { paddingHorizontal: 20, paddingVertical: 12, gap: 8 },
  body: { flex: 1 },
  bodyContent: { padding: 20, paddingBottom: 48 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 12 },
  action: {
    minHeight: 46,
    paddingHorizontal: 17,
    paddingVertical: 13,
    borderWidth: 1,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 8,
  },
  compact: { minHeight: 42, paddingHorizontal: 12, paddingVertical: 10, marginBottom: 0 },
  field: { marginBottom: 14 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 8 },
  input: {
    minHeight: 48,
    borderWidth: 1,
    borderRadius: 12,
    paddingHorizontal: 13,
    paddingVertical: 12,
    fontSize: 15,
  },
  rowCard: { borderWidth: 1, borderRadius: 18, padding: 16, marginBottom: 14 },
  rowHeading: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  notice: { padding: 13, borderRadius: 12, fontSize: 13, lineHeight: 21, marginBottom: 14 },
  total: { fontSize: 22, fontWeight: '600', marginVertical: 12 },
  mapping: { borderWidth: 1, borderRadius: 14, padding: 14, marginTop: 12, marginBottom: 14 },
  confirm: { minHeight: 48, justifyContent: 'center', marginVertical: 10 },
  preference: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginVertical: 12,
  },
  shortcut: { flexDirection: 'row', alignItems: 'center' },
  catchup: { borderWidth: 1, padding: 17, borderRadius: 18, marginBottom: 18 },
})
