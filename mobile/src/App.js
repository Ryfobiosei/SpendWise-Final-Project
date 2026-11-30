import 'expo-sqlite/localStorage/install'
import 'react-native-url-polyfill/auto'
import { configureDocumentExtraction } from '../../shared/documentExtraction'
if (Platform.OS === 'ios' && process.env.EXPO_PUBLIC_SIMULATOR_DOCUMENT_AI_URL)
  configureDocumentExtraction('local', process.env.EXPO_PUBLIC_SIMULATOR_DOCUMENT_AI_URL)
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import {
  Animated,
  ActivityIndicator,
  AppState,
  Alert,
  Appearance,
  BackHandler,
  Easing,
  Image,
  KeyboardAvoidingView,
  Modal,
  PanResponder,
  Platform,
  Pressable,
  ScrollView,
  StatusBar,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native'
import * as Linking from 'expo-linking'
import * as WebBrowser from 'expo-web-browser'
import { useFonts } from 'expo-font'
import { FONT_ASSETS, FONT_FAMILY } from './lib/fonts'
import { Text, TextInput } from './components/ui/Typography'
import Icon from './components/ui/icons/Icon'
import Skeleton from './components/ui/Skeleton'
import GlassSurface from './components/ui/GlassSurface'
import PlatformNavigation from './navigation/PlatformNavigation'
import PlatformRoot from './platform/PlatformRoot'
import SafeAreaView from './platform/PlatformSafeArea'
import usePlatformInsets from './platform/usePlatformInsets'
import { materialTheme } from './platform/android/materialTheme'
import { DARK_COLORS, LIGHT_COLORS } from './theme/palette'
import LaunchScreen from './components/startup/LaunchScreen'
import WelcomeScreen from './screens/WelcomeScreen'
import { MAIN_TABS, MORE_PAGES, SCREEN_DETAILS } from './config/navigation'
import { createTabBarScrollState, updateTabBarScroll } from './navigation/tabBarScroll.cjs'
import { supabase, supabaseConfigError } from './lib/supabase'
import PredictiveBudgeting from './features/analytics/PredictiveBudgeting'
import ResetDataCard from './features/settings/ResetDataCard'
import PasswordRecoveryScreen from './screens/PasswordRecoveryScreen'
import ExpenseCapture from './features/expenses/ExpenseCapture'
import { newExpenseDraft } from '../../shared/expenseCapture'
import { loadMoneyData } from '../../shared/moneyService'
import MoneyPlanner from './features/money/MoneyPlanner'
import StatementImports from './features/statements/StatementImports'
import PurchasePlanner from './features/money/PurchasePlanner'
import SpendingCoach from './features/analytics/SpendingCoach'
import {
  cacheOfflineSnapshot,
  clearOfflineCapture,
  enqueueCaptureBatch,
  readCaptureQueue,
  readOfflineSnapshot,
  removeCaptureBatch,
  syncCaptureQueue,
} from './services/captureOffline'
import { clearCaptureReminders } from './services/captureReminders'
import { authErrorMessage, isRecentlyCreated } from './features/auth/authHelpers'
import {
  categoryIcon,
  friendlyError,
  humanDate,
  money,
  monthLabel,
  monthNow,
  shiftMonth,
  today,
  welcomeLabel,
} from './lib/formatters'
import {
  createBudget,
  createCategory,
  createTransaction,
  deleteBudget,
  deleteCategory,
  createSavingsGoal,
  deleteSavingsGoal,
  deleteTransaction,
  getBudgetSpending,
  getFinancialTotals,
  getLargestExpenses,
  getMonthlyCashflow,
  listBudgets,
  listCategories,
  listRecentTransactions,
  listSavingsGoals,
  listRecurringItems,
  listTransactions,
  updateBudget,
  updateCategory,
  updateProfile,
  updateRecurringItem,
  updateSavingsGoal,
  updateTransaction,
  createRecurringItem,
  deleteRecurringItem,
  recordRecurringOccurrence,
  recordSavingsMovement,
  completeOnboarding,
} from './services/finance'

/**
 * Mobile composition root.
 *
 * Platform implementations live in `platform/ios` and `platform/android`.
 * Feature-sized screens and services live under `features`; this file connects
 * authentication, navigation, data refresh, and the remaining workspace pages.
 */
const THEME_STORAGE_KEY = 'spendwise.theme'
const INTRO_STORAGE_KEY = 'spendwise.intro.completed.v2'
let activeTheme = 'light'
const LIGHT_C = LIGHT_COLORS
const DARK_C = DARK_COLORS
const C = new Proxy(
  {},
  {
    get: (_target, key) => (activeTheme === 'dark' ? DARK_C : LIGHT_C)[key],
  },
)
const AnimatedPressable = Animated.createAnimatedComponent(Pressable)
function GlassCard({ children, style, ...props }) {
  return (
    <GlassSurface variant="card" colorScheme={activeTheme} style={style} {...props}>
      {children}
    </GlassSurface>
  )
}

async function sendWelcomeEmail() {
  const { error } = await supabase.functions.invoke('send-welcome-email')
  if (error) throw error
}

export default function App() {
  return (
    <PlatformRoot>
      <SpendWiseApp />
    </PlatformRoot>
  )
}

// Application shell, navigation, and shared data lifecycle.
function SpendWiseApp() {
  const [fontsLoaded, fontError] = useFonts(FONT_ASSETS)
  const { width: screenWidth } = useWindowDimensions()
  const [theme, setTheme] = useState(() => {
    try {
      return localStorage.getItem(THEME_STORAGE_KEY) === 'dark' ? 'dark' : 'light'
    } catch {
      return 'light'
    }
  })
  activeTheme = theme
  const [session, setSession] = useState(null)
  const [authReady, setAuthReady] = useState(false)
  const [introComplete, setIntroComplete] = useState(() => {
    try {
      return localStorage.getItem(INTRO_STORAGE_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [resetMode, setResetMode] = useState(false)
  const [recoveryError, setRecoveryError] = useState('')
  const [tab, setTab] = useState('Overview')
  const [section, setSection] = useState('')
  const [selectedMonth, setSelectedMonth] = useState(monthNow())
  const [profile, setProfile] = useState({
    full_name: '',
    currency: 'GHS',
    onboarding_completed: true,
  })
  const [data, setData] = useState({
    transactions: [],
    transactionCount: 0,
    categories: [],
    budgets: [],
    goals: [],
    goalsUnavailable: false,
    goalsError: '',
    recurring: [],
    recurringUnavailable: false,
    spent: {},
    totals: {},
    trend: [],
    biggest: [],
    recent: [],
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [form, setForm] = useState(null)
  const [captureOpen, setCaptureOpen] = useState(false)
  const [moneyData, setMoneyData] = useState({
    wallets: [],
    debts: [],
    plans: [],
    epoch: 0,
    loaded: false,
    error: '',
  })
  const [offlineQueue, setOfflineQueue] = useState([])
  const [cachedData, setCachedData] = useState(false)
  const pageScrollRef = useRef(null)
  const tabBarScroll = useRef(createTabBarScrollState())
  const [tabBarCompact, setTabBarCompact] = useState(false)
  const swipeOffset = useRef(new Animated.Value(0)).current
  const swipeContext = useRef({ tab: 'Overview', section: '' })
  const handledAuthUrls = useRef(new Set())
  const activeUserId = useRef(null)
  const refreshRequestId = useRef(0)
  const [dataResetVersion, setDataResetVersion] = useState(0)
  const [dataResetNotice, setDataResetNotice] = useState('')

  useEffect(() => {
    try {
      localStorage.setItem(THEME_STORAGE_KEY, theme)
    } catch {}
    if (Platform.OS === 'android') Appearance.setColorScheme(theme)
  }, [theme])

  useEffect(() => {
    swipeContext.current = { tab, section }
  }, [tab, section])

  const resetTabBarScroll = useCallback(() => {
    tabBarScroll.current = createTabBarScrollState()
    setTabBarCompact(false)
  }, [])

  const beginPageScroll = useCallback((event) => {
    const previous = tabBarScroll.current
    const start = updateTabBarScroll(
      createTabBarScrollState(0, previous.compact),
      event.nativeEvent,
    )
    tabBarScroll.current = { ...start, active: true }
    if (start.compact !== previous.compact) setTabBarCompact(start.compact)
  }, [])

  const handlePageScroll = useCallback((event) => {
    const previous = tabBarScroll.current
    const next = updateTabBarScroll(previous, event.nativeEvent)
    tabBarScroll.current = next
    if (next.compact !== previous.compact) setTabBarCompact(next.compact)
  }, [])

  const navigateTab = useCallback(
    (nextTab) => {
      resetTabBarScroll()
      swipeContext.current = { tab: nextTab, section: '' }
      setTab(nextTab)
      setSection('')
      pageScrollRef.current?.scrollTo({ y: 0, animated: true })
    },
    [resetTabBarScroll],
  )

  const navigateSection = useCallback(
    (nextSection) => {
      resetTabBarScroll()
      const sectionName = nextSection || ''
      swipeContext.current = { tab: 'More', section: sectionName }
      setTab('More')
      setSection(sectionName)
      pageScrollRef.current?.scrollTo({ y: 0, animated: true })
    },
    [resetTabBarScroll],
  )

  useEffect(() => {
    if (Platform.OS !== 'android' || !session) return
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => {
      if (section) {
        navigateSection('')
        return true
      }
      if (tab !== 'Overview') {
        navigateTab('Overview')
        return true
      }
      return false
    })
    return () => subscription.remove()
  }, [session, section, tab, navigateSection, navigateTab])

  const swipeResponder = useMemo(
    () =>
      PanResponder.create({
        onMoveShouldSetPanResponder: (_event, gesture) =>
          Platform.OS !== 'android' &&
          Math.abs(gesture.dx) > 18 &&
          Math.abs(gesture.dx) > Math.abs(gesture.dy) * 1.3,
        onPanResponderGrant: () => swipeOffset.stopAnimation(),
        onPanResponderMove: (_event, gesture) => {
          const edgeResistance = Math.max(
            -screenWidth * 0.82,
            Math.min(screenWidth * 0.82, gesture.dx * 0.88),
          )
          swipeOffset.setValue(edgeResistance)
        },
        onPanResponderTerminationRequest: () => false,
        onPanResponderTerminate: () => {
          Animated.spring(swipeOffset, {
            toValue: 0,
            useNativeDriver: true,
            tension: 115,
            friction: 19,
          }).start()
        },
        onPanResponderRelease: (_event, gesture) => {
          const travelledEnough =
            Math.abs(gesture.dx) >= 68 ||
            (Math.abs(gesture.dx) >= 38 && Math.abs(gesture.vx) >= 0.55)
          if (!travelledEnough || Math.abs(gesture.dx) < Math.abs(gesture.dy) * 1.3) {
            Animated.spring(swipeOffset, {
              toValue: 0,
              useNativeDriver: true,
              tension: 115,
              friction: 19,
            }).start()
            return
          }
          const { tab: activeTab, section: activeSection } = swipeContext.current
          const moveLeft = gesture.dx < 0
          let navigate

          if (activeSection) {
            const currentIndex = MORE_PAGES.indexOf(activeSection)
            if (moveLeft && currentIndex < MORE_PAGES.length - 1)
              navigate = () => navigateSection(MORE_PAGES[currentIndex + 1])
            else if (!moveLeft)
              navigate = () => navigateSection(currentIndex > 0 ? MORE_PAGES[currentIndex - 1] : '')
          } else if (activeTab === 'More' && moveLeft) {
            navigate = () => navigateSection(MORE_PAGES[0])
          } else {
            const currentIndex = MAIN_TABS.indexOf(activeTab)
            const nextIndex = currentIndex + (moveLeft ? 1 : -1)
            if (nextIndex >= 0 && nextIndex < MAIN_TABS.length)
              navigate = () => navigateTab(MAIN_TABS[nextIndex])
          }

          if (!navigate) {
            Animated.spring(swipeOffset, {
              toValue: 0,
              useNativeDriver: true,
              tension: 115,
              friction: 19,
            }).start()
            return
          }

          const direction = moveLeft ? -1 : 1
          Animated.timing(swipeOffset, {
            toValue: direction * screenWidth,
            duration: 190,
            easing: Easing.out(Easing.cubic),
            useNativeDriver: true,
          }).start(({ finished }) => {
            if (!finished) return
            swipeOffset.setValue(-direction * Math.min(screenWidth * 0.18, 76))
            navigate()
            requestAnimationFrame(() => {
              Animated.spring(swipeOffset, {
                toValue: 0,
                useNativeDriver: true,
                tension: 105,
                friction: 21,
              }).start()
            })
          })
        },
      }),
    [navigateSection, navigateTab, screenWidth, swipeOffset],
  )

  useEffect(() => {
    if (supabaseConfigError) {
      setAuthReady(true)
      return undefined
    }
    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, next) => {
      if (event === 'SIGNED_OUT') {
        clearCaptureReminders().catch(() => {})
      }
      setSession(next)
      setAuthReady(true)
      if (event === 'PASSWORD_RECOVERY') {
        setRecoveryError('')
        setResetMode(true)
      }
    })
    supabase.auth
      .getSession()
      .then(({ data: result }) => {
        setSession(result.session)
        setAuthReady(true)
      })
      .catch(() => setAuthReady(true))
    return () => subscription.unsubscribe()
  }, [])

  const handleAuthUrl = useCallback(async (url) => {
    const isInstalledCallback =
      typeof url === 'string' && url.startsWith('spendwise://auth/callback')
    const isExpoGoCallback =
      typeof url === 'string' && /^exp:\/\//i.test(url) && url.includes('/--/auth/callback')
    if ((!isInstalledCallback && !isExpoGoCallback) || handledAuthUrls.current.has(url)) return
    handledAuthUrls.current.add(url)
    let recoveryLink = false
    try {
      const parsed = new URL(url)
      const params = parsed.searchParams
      const hash = new URLSearchParams(parsed.hash.replace(/^#/, ''))
      const accessToken = hash.get('access_token') || params.get('access_token')
      const refreshToken = hash.get('refresh_token') || params.get('refresh_token')
      const tokenHash = params.get('token_hash') || hash.get('token_hash')
      const callbackType = params.get('type') || hash.get('type')
      const type = callbackType || 'signup'
      recoveryLink = type === 'recovery'
      const code = params.get('code')
      const callbackError =
        params.get('error_description') ||
        params.get('error') ||
        hash.get('error_description') ||
        hash.get('error')
      if (callbackError) {
        if (recoveryLink) {
          setRecoveryError('This reset link has expired or is no longer available.')
          setResetMode(true)
        } else Alert.alert('Email link problem', callbackError)
        return
      }
      let authError
      let authData
      if (accessToken && refreshToken) {
        authData = await supabase.auth.setSession({
          access_token: accessToken,
          refresh_token: refreshToken,
        })
        authError = authData.error
      } else if (tokenHash) {
        authData = await supabase.auth.verifyOtp({ token_hash: tokenHash, type })
        authError = authData.error
      } else if (code) {
        authData = await supabase.auth.exchangeCodeForSession(code)
        authError = authData.error
      } else {
        if (recoveryLink) {
          setRecoveryError('This reset link is missing its sign-in details.')
          setResetMode(true)
        } else
          Alert.alert(
            'Link could not be used',
            'This email link is missing its sign-in details. Request a new link and open it on this device.',
          )
        return
      }
      if (authError) {
        if (recoveryLink) {
          setRecoveryError('This reset link has expired or is no longer available.')
          setResetMode(true)
        } else Alert.alert('Confirmation failed', authErrorMessage(authError))
      } else if (type === 'recovery') {
        setRecoveryError('')
        setResetMode(true)
      } else {
        const wasJustCreated = isRecentlyCreated(authData?.data?.user)
        let welcomeEmailFailed = false
        if (wasJustCreated) {
          try {
            await sendWelcomeEmail()
          } catch {
            welcomeEmailFailed = true
          }
        }
        if (callbackType === 'signup')
          Alert.alert(
            'Email confirmed',
            welcomeEmailFailed
              ? 'Your SpendWise account is ready. We could not send the welcome email yet.'
              : 'Your SpendWise account is ready.',
          )
        else if (welcomeEmailFailed)
          Alert.alert(
            'Signed in',
            'Your account is ready, but we could not send the welcome email yet.',
          )
      }
    } catch (error) {
      if (recoveryLink) {
        setRecoveryError('This reset link has expired or is no longer available.')
        setResetMode(true)
      } else Alert.alert('Confirmation failed', authErrorMessage(error))
    }
  }, [])

  useEffect(() => {
    Linking.getInitialURL()
      .then(handleAuthUrl)
      .catch(() => {})
    const sub = Linking.addEventListener('url', ({ url }) => {
      WebBrowser.dismissBrowser().catch(() => {})
      handleAuthUrl(url)
    })
    return () => sub.remove()
  }, [handleAuthUrl])

  const user = session?.user
  activeUserId.current = user?.id || null
  const refresh = useCallback(async () => {
    if (!user) return
    const requestId = ++refreshRequestId.current
    const isCurrentRequest = () =>
      requestId === refreshRequestId.current && activeUserId.current === user.id
    setBusy(true)
    setError('')
    const month = selectedMonth
    try {
      const [
        categories,
        txResult,
        budgets,
        spent,
        totals,
        trend,
        biggest,
        recent,
        goalsResult,
        recurringResult,
        profileResult,
        moneyResult,
      ] = await Promise.all([
        listCategories(user.id),
        listTransactions(user.id, {}, 0),
        listBudgets(user.id, month),
        getBudgetSpending(user.id, month),
        getFinancialTotals(user.id, month),
        getMonthlyCashflow(user.id, month, 6),
        getLargestExpenses(user.id, month),
        listRecentTransactions(user.id),
        listSavingsGoals(user.id)
          .then((rows) => ({ rows, unavailable: false, error: '' }))
          .catch((goalError) => ({
            rows: [],
            unavailable: true,
            error: goalError?.message || 'Could not load savings goal transfers.',
          })),
        listRecurringItems(user.id)
          .then((rows) => ({ rows, unavailable: false }))
          .catch(() => ({ rows: [], unavailable: true })),
        supabase
          .from('profiles')
          .select('full_name,currency,onboarding_completed')
          .eq('id', user.id)
          .maybeSingle(),
        loadMoneyData(supabase, user.id, { includePlanning: false })
          .then((result) => ({ ...result, loaded: true, error: '' }))
          .catch((moneyError) => ({ error: friendlyError(moneyError), loaded: false })),
      ])
      if (!isCurrentRequest()) return
      if (profileResult.error) throw profileResult.error
      const nextData = {
        loadedMonth: month,
        transactions: txResult.transactions,
        transactionCount: txResult.count,
        categories,
        budgets,
        spent,
        totals,
        trend,
        biggest,
        recent,
        goals: goalsResult.rows,
        goalsUnavailable: goalsResult.unavailable,
        goalsError: goalsResult.error,
        recurring: recurringResult.rows,
        recurringUnavailable: recurringResult.unavailable,
      }
      const nextProfile = profileResult.data || {
        full_name: '',
        currency: 'GHS',
        onboarding_completed: true,
      }
      setData(nextData)
      setProfile(nextProfile)
      setCachedData(false)
      setMoneyData((current) => ({ ...current, ...moneyResult }))
      if (moneyResult.loaded) {
        try {
          cacheOfflineSnapshot(user.id, {
            data: nextData,
            profile: nextProfile,
            money: moneyResult,
            epoch: moneyResult.epoch,
          })
        } catch (cacheError) {
          setError(friendlyError(cacheError))
        }
      }
    } catch (e) {
      if (isCurrentRequest()) setError(friendlyError(e))
    } finally {
      if (isCurrentRequest()) setBusy(false)
    }
  }, [user, selectedMonth])

  useEffect(() => {
    setData({
      transactions: [],
      transactionCount: 0,
      categories: [],
      budgets: [],
      goals: [],
      goalsUnavailable: false,
      goalsError: '',
      recurring: [],
      recurringUnavailable: false,
      spent: {},
      totals: {},
      trend: [],
      biggest: [],
      recent: [],
    })
    setDataResetNotice('')
    setCaptureOpen(false)
    setOfflineQueue(user?.id ? readCaptureQueue(user.id) : [])
    const snapshot = user?.id ? readOfflineSnapshot(user.id) : null
    if (snapshot) {
      setData(snapshot.data)
      setProfile(snapshot.profile)
      setMoneyData(snapshot.money)
      setCachedData(true)
    } else {
      setMoneyData({ wallets: [], debts: [], plans: [], epoch: 0, loaded: false, error: '' })
      setCachedData(false)
    }
    resetTabBarScroll()
  }, [resetTabBarScroll, user?.id])

  useEffect(() => {
    refresh()
    return () => {
      refreshRequestId.current += 1
    }
  }, [refresh, dataResetVersion])

  const syncOffline = useCallback(async () => {
    const owner = user?.id
    if (
      !owner ||
      !readCaptureQueue(owner).some((batch) => batch.status !== 'synced' && !batch.stale)
    )
      return
    const result = await syncCaptureQueue(supabase, owner, () => {
      if (activeUserId.current === owner) setOfflineQueue(readCaptureQueue(owner))
    })
    if (activeUserId.current === owner && result.saved > 0) await refresh()
  }, [user?.id, refresh])
  useEffect(() => {
    if (!user?.id) return undefined
    syncOffline().catch(() => {})
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') syncOffline().catch(() => {})
    }, 30_000)
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') syncOffline().catch(() => {})
    })
    return () => {
      clearInterval(timer)
      listener.remove()
    }
  }, [user?.id, syncOffline])

  async function queueOffline(owner, rows, epoch) {
    if (activeUserId.current !== owner)
      throw new Error('Your account changed. Open the entry again.')
    enqueueCaptureBatch(owner, rows, epoch)
    setOfflineQueue(readCaptureQueue(owner))
  }

  function handleDataReset(resetUserId) {
    if (activeUserId.current !== resetUserId) return
    refreshRequestId.current += 1
    clearOfflineCapture(resetUserId)
    clearCaptureReminders().catch(() => {})
    setOfflineQueue([])
    setMoneyData({ wallets: [], debts: [], plans: [], epoch: 0, loaded: false, error: '' })
    setCachedData(false)
    setData({
      transactions: [],
      transactionCount: 0,
      categories: [],
      budgets: [],
      goals: [],
      goalsUnavailable: false,
      goalsError: '',
      recurring: [],
      recurringUnavailable: false,
      spent: {},
      totals: {},
      trend: [],
      biggest: [],
      recent: [],
    })
    setProfile((current) => ({ ...current, onboarding_completed: false }))
    setForm(null)
    setCaptureOpen(false)
    setError('')
    setSelectedMonth(monthNow())
    setDataResetVersion((version) => version + 1)
    setDataResetNotice('Your financial data has been reset. Your starter categories are ready.')
    navigateTab('Overview')
  }

  const wrapped = async (fn, successMessage) => {
    try {
      await fn()
      setForm(null)
      setError('')
      await refresh()
      if (successMessage) Alert.alert('Saved', successMessage)
      return { ok: true }
    } catch (e) {
      const message = friendlyError(e)
      setError(message)
      return { ok: false, error: message }
    }
  }

  const fontsSettled = Boolean(fontsLoaded || fontError)
  const launchProps = { ready: fontsSettled && authReady, fontsLoaded, fontsSettled }
  if (!launchProps.ready) return <LaunchScreen {...launchProps} />
  if (supabaseConfigError)
    return (
      <LaunchScreen {...launchProps}>
        <ConfigurationScreen />
      </LaunchScreen>
    )
  if (!introComplete)
    return (
      <LaunchScreen {...launchProps}>
        <WelcomeScreen
          theme={theme}
          onContinue={() => {
            try {
              localStorage.setItem(INTRO_STORAGE_KEY, 'true')
            } catch {}
            setIntroComplete(true)
          }}
        />
      </LaunchScreen>
    )
  if (resetMode)
    return (
      <LaunchScreen {...launchProps}>
        <PasswordRecoveryScreen
          key={session?.user?.id || 'signed-out'}
          colors={theme === 'dark' ? DARK_C : LIGHT_C}
          session={session}
          recoveryError={recoveryError}
          onComplete={() => {
            setResetMode(false)
            setRecoveryError('')
          }}
        />
      </LaunchScreen>
    )
  if (!session)
    return (
      <LaunchScreen {...launchProps}>
        <AuthScreen />
      </LaunchScreen>
    )

  const screen = section || tab
  const title = section || tab
  const initial = (profile.full_name || user.email || 'S').trim().charAt(0).toUpperCase()
  const pageProps = {
    data,
    profile,
    setProfile,
    error,
    busy,
    refresh,
    setForm,
    openCapture: () => setCaptureOpen(true),
    setTab: navigateTab,
    setSection: navigateSection,
    selectedMonth,
    setSelectedMonth,
    monthDataReady: data.loadedMonth === selectedMonth,
    wrapped,
    user,
    theme,
    setTheme,
  }
  const pendingCount = offlineQueue
    .filter((batch) => batch.status !== 'synced')
    .reduce((total, batch) => total + batch.rows.length, 0)

  return (
    <LaunchScreen {...launchProps}>
      <SafeAreaView style={styles.safe}>
        <View pointerEvents="none" style={styles.ambientBackdrop}>
          <View style={styles.ambientGlowTop} />
          <View style={styles.ambientGlowBottom} />
        </View>
        <StatusBar
          barStyle={theme === 'dark' ? 'light-content' : 'dark-content'}
          backgroundColor={C.paper}
        />
        <View style={styles.topbar}>
          {!!section && (
            <FluidPressable
              feedback="subtle"
              accessibilityRole="button"
              accessibilityLabel="Back to More"
              onPress={() => navigateSection('')}
            >
              <GlassSurface
                colorScheme={activeTheme}
                effectStyle="clear"
                style={styles.toolbarCircle}
                interactive
              >
                <Icon name="chevron-left" size={22} color={C.ink} />
              </GlassSurface>
            </FluidPressable>
          )}
          <View style={styles.brandPill}>
            <Image
              source={require('../assets/spendwise-wallet.png')}
              style={styles.brandMark}
              resizeMode="contain"
              accessible={false}
            />
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text numberOfLines={1} style={styles.brandName}>
                SpendWise
              </Text>
              <Text numberOfLines={1} style={styles.brandCaption}>
                PERSONAL FINANCE
              </Text>
            </View>
          </View>
          <FluidPressable
            feedback="subtle"
            accessibilityRole="button"
            accessibilityLabel="Open settings"
            onPress={() => navigateSection('Settings')}
          >
            <GlassSurface
              colorScheme={activeTheme}
              effectStyle="clear"
              style={styles.toolbarCircle}
              interactive
            >
              <Text style={styles.avatarText}>{initial}</Text>
            </GlassSurface>
          </FluidPressable>
        </View>
        <ScrollView
          ref={pageScrollRef}
          {...swipeResponder.panHandlers}
          onScrollBeginDrag={beginPageScroll}
          onScroll={handlePageScroll}
          scrollEventThrottle={16}
          style={styles.page}
          contentContainerStyle={styles.pageContent}
          keyboardShouldPersistTaps="handled"
          accessibilityHint="Swipe horizontally to move between tabs and pages. Scroll vertically to view the current page."
        >
          <ScreenTransition screenKey={screen}>
            <View style={styles.pageHeading}>
              <View style={{ flex: 1 }}>
                {screen === 'Overview' && (
                  <Text style={styles.eyebrow}>
                    {`${welcomeLabel()}, ${(profile.full_name || user.email?.split('@')[0] || 'there').trim().split(/\s+/)[0]}`}
                  </Text>
                )}
                <Text style={styles.heading}>
                  {screen === 'Overview' ? 'Your overview' : title}
                </Text>
                {screen !== 'Overview' && (
                  <Text style={styles.headingSubtitle}>{SCREEN_DETAILS[screen]}</Text>
                )}
              </View>
              <FluidPressable
                feedback="subtle"
                accessibilityRole="button"
                accessibilityLabel="Refresh page"
                accessibilityState={{ disabled: busy, busy }}
                disabled={busy}
                onPress={refresh}
              >
                <GlassSurface
                  colorScheme={activeTheme}
                  effectStyle="clear"
                  style={styles.toolbarCircle}
                  interactive
                >
                  {busy ? (
                    <ActivityIndicator color={C.green} />
                  ) : (
                    <Icon name="recurring" size={20} color={C.muted} />
                  )}
                </GlassSurface>
              </FluidPressable>
            </View>
            {error ? <Notice text={error} onClose={() => setError('')} /> : null}
            {!!dataResetNotice && (
              <Notice success text={dataResetNotice} onClose={() => setDataResetNotice('')} />
            )}
            {cachedData && (
              <Notice text="Showing your last saved account data from this device. Reports may be out of date while offline." />
            )}
            {pendingCount > 0 && (
              <GlassCard style={styles.card}>
                <Text style={styles.rowTitle}>
                  {pendingCount} transaction{pendingCount === 1 ? '' : 's'} waiting to sync
                </Text>
                <Text style={styles.rowMeta}>
                  Pending entries are shown separately from saved reports and forecasts.
                </Text>
                <SmallAction
                  title="Review offline entries"
                  onPress={() => navigateSection('Offline entries')}
                />
              </GlassCard>
            )}
            {(screen === 'Overview' || screen === 'Activity') && (
              <FluidPressable
                feedback="card"
                accessibilityRole="button"
                accessibilityLabel="Add expenses"
                onPress={() => setCaptureOpen(true)}
                style={{ marginBottom: 20 }}
              >
                <GlassSurface
                  colorScheme={theme}
                  interactive
                  effectStyle="regular"
                  style={{
                    borderRadius: 22,
                    padding: 16,
                    flexDirection: 'row',
                    alignItems: 'center',
                    gap: 12,
                  }}
                >
                  <Icon name="plus" size={22} color={C.green} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.rowTitle}>Add expenses</Text>
                    <Text style={styles.rowMeta}>Quick entry, receipt or multiple purchases</Text>
                  </View>
                  <Icon name="chevron-right" size={18} color={C.muted} />
                </GlassSurface>
              </FluidPressable>
            )}
            <ExpenseCapture
              key={user.id}
              userId={user.id}
              open={captureOpen}
              onOpenChange={setCaptureOpen}
              categories={data.categories}
              transactions={data.transactions}
              currency={profile.currency || 'GHS'}
              colors={theme === 'dark' ? DARK_C : LIGHT_C}
              onSaved={refresh}
              resetVersion={dataResetVersion}
              wallets={moneyData.wallets}
              epoch={moneyData.epoch}
              onQueue={moneyData.loaded ? queueOffline : undefined}
            />
            <Animated.View
              style={{
                transform: [
                  { translateX: swipeOffset },
                  {
                    scale: swipeOffset.interpolate({
                      inputRange: [-screenWidth, 0, screenWidth],
                      outputRange: [0.985, 1, 0.985],
                      extrapolate: 'clamp',
                    }),
                  },
                ],
              }}
            >
              {screen === 'Overview' && <Overview {...pageProps} />}
              {screen === 'Activity' && <TransactionsPage {...pageProps} />}
              {screen === 'Statement Imports' && (
                <StatementImports
                  key={`${user.id}-${dataResetVersion}`}
                  userId={user.id}
                  colors={theme === 'dark' ? DARK_C : LIGHT_C}
                  onSaved={refresh}
                />
              )}
              {screen === 'Budgets' && <BudgetsPage {...pageProps} />}
              {screen === 'Insights' && <InsightsPage {...pageProps} />}
              {screen === 'Purchase planner' && (
                <PurchasePlanner
                  data={data}
                  currency={profile.currency || 'GHS'}
                  colors={theme === 'dark' ? DARK_C : LIGHT_C}
                />
              )}
              {screen === 'Savings goals' && <SavingsGoalsPage {...pageProps} />}
              {screen === 'Recurring reminders' && <RecurringPage {...pageProps} />}
              {screen === 'Categories' && <CategoriesPage {...pageProps} />}
              {screen === 'Settings' && (
                <SettingsPage
                  {...pageProps}
                  onDataReset={handleDataReset}
                  signOut={async () => {
                    const { error: e } = await supabase.auth.signOut({ scope: 'local' })
                    if (e) setError(e.message)
                  }}
                />
              )}
              {screen === 'More' && (
                <MorePage
                  onNavigate={navigateSection}
                  onSignOut={async () => {
                    const { error: e } = await supabase.auth.signOut({ scope: 'local' })
                    if (e) setError(e.message)
                  }}
                  email={user.email}
                />
              )}
              {['Wallets', 'Offline entries'].includes(screen) && (
                <MoneyPlanner
                  section={screen}
                  userId={user.id}
                  money={moneyData}
                  data={data}
                  currency={profile.currency || 'GHS'}
                  colors={theme === 'dark' ? DARK_C : LIGHT_C}
                  onSaved={refresh}
                  queue={offlineQueue}
                  onSync={syncOffline}
                  onRemoveQueue={(id) => {
                    removeCaptureBatch(user.id, id)
                    setOfflineQueue(readCaptureQueue(user.id))
                  }}
                />
              )}
            </Animated.View>
          </ScreenTransition>
        </ScrollView>
        {!section && (
          <PlatformNavigation
            tabs={MAIN_TABS}
            tab={tab}
            compact={tabBarCompact}
            theme={theme}
            colors={theme === 'dark' ? DARK_C : LIGHT_C}
            onNavigate={navigateTab}
          />
        )}
        <FinanceModal
          visible={!!form}
          form={form}
          setForm={setForm}
          data={data}
          wallets={moneyData.wallets}
          onQueue={
            moneyData.loaded
              ? async (value) => {
                  await queueOffline(user.id, [newExpenseDraft(value)], moneyData.epoch)
                  setForm(null)
                  Alert.alert(
                    'Saved on this device',
                    'This transaction is pending. It will sync when SpendWise reconnects.',
                  )
                }
              : undefined
          }
          onSave={async (value) => {
            if (!form) return
            const { kind, record } = form
            return wrapped(async () => {
              if (kind === 'transaction')
                return record?.id
                  ? updateTransaction(user.id, record.id, value)
                  : createTransaction(user.id, value)
              if (kind === 'budget')
                return record?.id
                  ? updateBudget(user.id, record.id, value)
                  : createBudget(user.id, value)
              if (kind === 'category')
                return record?.id
                  ? updateCategory(user.id, record.id, value)
                  : createCategory(user.id, value)
              if (kind === 'savings goal')
                return record?.id
                  ? updateSavingsGoal(user.id, record.id, value)
                  : createSavingsGoal(user.id, value)
              if (kind === 'savings movement') return recordSavingsMovement(user.id, value)
              if (kind === 'recurring')
                return record?.id
                  ? updateRecurringItem(user.id, record.id, value)
                  : createRecurringItem(user.id, value)
            })
          }}
        />
      </SafeAreaView>
    </LaunchScreen>
  )
}

function ConfigurationScreen() {
  return (
    <View style={styles.center}>
      <Text style={styles.logoBig}>SpendWise</Text>
      <Text style={styles.authTitle}>SpendWise is unavailable</Text>
      <Text style={styles.mutedCenter}>
        We could not connect to the account service. Please try again later.
      </Text>
    </View>
  )
}

function ScreenTransition({ screenKey, children }) {
  const opacity = useRef(new Animated.Value(0)).current
  const offset = useRef(new Animated.Value(6)).current
  useEffect(() => {
    opacity.setValue(0)
    offset.setValue(10)
    Animated.parallel([
      Animated.timing(opacity, { toValue: 1, duration: 220, useNativeDriver: true }),
      Animated.spring(offset, { toValue: 0, speed: 22, bounciness: 3, useNativeDriver: true }),
    ]).start()
  }, [screenKey, opacity, offset])
  return (
    <Animated.View style={{ opacity, transform: [{ translateY: offset }] }}>
      {children}
    </Animated.View>
  )
}

// Authentication and account recovery entry screen.
function AuthScreen() {
  const [mode, setMode] = useState('login')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [confirmPassword, setConfirmPassword] = useState('')
  const [name, setName] = useState('')
  const [passwordVisible, setPasswordVisible] = useState(false)
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false)
  const [working, setWorking] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  const redirectTo = Linking.createURL('auth/callback')
  const submit = async () => {
    setWorking(true)
    setMessage('')
    setError('')
    try {
      const normalizedEmail = email.trim()
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail))
        throw new Error('Enter a valid email address.')
      if (mode === 'forgot') {
        const { error: e } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo,
        })
        if (e) throw e
        setMessage(
          'If an account uses that address, a password reset link is on its way. Check your inbox and spam folder, then open the most recent email.',
        )
      } else if (mode === 'register') {
        if (name.trim().length < 1 || name.trim().length > 80)
          throw new Error('Enter a name between 1 and 80 characters.')
        if (password.length < 8) throw new Error('Choose a password with at least 8 characters.')
        if (password !== confirmPassword) throw new Error('The passwords do not match.')
        const { data, error: e } = await supabase.auth.signUp({
          email: normalizedEmail,
          password,
          options: {
            data: { full_name: name.trim() },
            emailRedirectTo: redirectTo,
          },
        })
        if (e) throw e
        if (data.session) {
          try {
            await sendWelcomeEmail()
            setMessage('Account created. You are signed in, and a welcome email is on its way.')
          } catch {
            setError('Your account is ready. You are signed in.')
          }
        } else if (data.user?.identities?.length === 0)
          setMessage(
            'An account may already use this email. Try signing in or use Forgot password.',
          )
        else
          setMessage(
            'Check your inbox to confirm your email. Once confirmed, SpendWise will open securely on this device.',
          )
      } else {
        const { error: e } = await supabase.auth.signInWithPassword({
          email: normalizedEmail,
          password,
        })
        if (e) throw e
      }
    } catch (e) {
      setError(authErrorMessage(e))
    } finally {
      setWorking(false)
    }
  }
  return (
    <SafeAreaView style={styles.safe}>
      <StatusBar
        barStyle={activeTheme === 'dark' ? 'light-content' : 'dark-content'}
        backgroundColor={C.paper}
      />
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.authWrap}
      >
        <ScrollView contentContainerStyle={styles.authContent} keyboardShouldPersistTaps="handled">
          <View style={styles.authBrand}>
            <Image
              source={require('../assets/spendwise-wallet.png')}
              style={styles.brandMarkLarge}
              resizeMode="contain"
              accessible={false}
            />
            <Text style={styles.logoBig}>SpendWise</Text>
          </View>
          <View style={styles.authIntro}>
            <View style={styles.authBadge}>
              <View style={styles.authBadgeDot} />
              <Text style={styles.authBadgeText}>MONEY, MADE CLEARER</Text>
            </View>
            <Text style={styles.authHeadline}>A calmer way to{'\n'}handle money.</Text>
            <Text style={styles.authSub}>Track spending, manage budgets and plan savings.</Text>
          </View>
          <GlassCard style={styles.authCard}>
            <View style={styles.authCardHeading}>
              <View style={styles.authSecurityMark}>
                <Icon name="shield" size={18} color={C.green} />
              </View>
              <View style={styles.authCardHeadingCopy}>
                <Text style={styles.eyebrow}>
                  {mode === 'login'
                    ? 'SECURE EMAIL SIGN-IN'
                    : mode === 'forgot'
                      ? 'PASSWORD RESET'
                      : 'CREATE YOUR PRIVATE SPACE'}
                </Text>
                <Text style={styles.authTitle}>
                  {mode === 'login'
                    ? 'Welcome back.'
                    : mode === 'forgot'
                      ? 'Reset your password.'
                      : 'Start with clarity.'}
                </Text>
              </View>
            </View>
            <Text style={styles.authCardSub}>
              {mode === 'login'
                ? 'Use your email to continue where you left off.'
                : mode === 'forgot'
                  ? 'We’ll send a secure reset link to your inbox.'
                  : 'One private email account for your complete money picture.'}
            </Text>
            {mode === 'register' && (
              <Field
                label="Full name"
                value={name}
                onChangeText={setName}
                placeholder="Your name"
                autoCapitalize="words"
                autoComplete="name"
                returnKeyType="next"
              />
            )}
            <Field
              label="Email address"
              value={email}
              onChangeText={(value) => {
                setEmail(value)
                setMessage('')
                setError('')
              }}
              placeholder="you@example.com"
              keyboardType="email-address"
              autoCapitalize="none"
              autoCorrect={false}
              autoComplete="email"
              textContentType="emailAddress"
              returnKeyType={mode === 'forgot' ? 'send' : 'next'}
            />
            {mode !== 'forgot' && (
              <PasswordField
                label="Password"
                value={password}
                onChangeText={setPassword}
                placeholder="At least 8 characters"
                visible={passwordVisible}
                onToggle={() => setPasswordVisible((visible) => !visible)}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete={mode === 'register' ? 'new-password' : 'password'}
                textContentType={mode === 'register' ? 'newPassword' : 'password'}
              />
            )}
            {mode === 'register' && (
              <PasswordField
                label="Confirm password"
                value={confirmPassword}
                onChangeText={setConfirmPassword}
                placeholder="Enter it again"
                visible={confirmPasswordVisible}
                onToggle={() => setConfirmPasswordVisible((visible) => !visible)}
                autoCapitalize="none"
                autoCorrect={false}
                autoComplete="new-password"
                textContentType="newPassword"
                returnKeyType="done"
                onSubmitEditing={submit}
              />
            )}
            {error ? <Notice text={error} /> : null}
            {message ? <Notice text={message} success /> : null}
            <PrimaryButton
              title={
                working
                  ? 'Please wait…'
                  : mode === 'login'
                    ? 'Sign in securely'
                    : mode === 'forgot'
                      ? 'Send reset link'
                      : 'Create account'
              }
              onPress={submit}
              disabled={
                working ||
                !email ||
                (mode !== 'forgot' && !password) ||
                (mode === 'register' && (!name.trim() || !confirmPassword))
              }
            />
            {mode === 'login' && (
              <FluidPressable
                feedback="subtle"
                onPress={() => {
                  setMode('forgot')
                  setError('')
                  setMessage('')
                }}
                style={styles.linkButton}
              >
                <Text style={styles.link}>Forgot password?</Text>
              </FluidPressable>
            )}
            <FluidPressable
              feedback="subtle"
              onPress={() => {
                setMode(mode === 'login' ? 'register' : 'login')
                setError('')
                setMessage('')
              }}
              style={styles.switchMode}
            >
              <Text style={styles.muted}>
                {mode === 'login' ? 'New to SpendWise? ' : 'Already have an account? '}
                <Text style={styles.link}>{mode === 'login' ? 'Create one' : 'Sign in'}</Text>
              </Text>
            </FluidPressable>
          </GlassCard>
          <View style={styles.authTrust}>
            <Icon name="shield" size={15} color={C.green} />
            <Text style={styles.secureNote}>Private email access. No third-party sign-in.</Text>
          </View>
        </ScrollView>
      </KeyboardAvoidingView>
    </SafeAreaView>
  )
}

function FluidPressable({
  children,
  style,
  disabled,
  feedback = 'button',
  onPressIn,
  onPressOut,
  ...props
}) {
  const press = useRef(new Animated.Value(0)).current
  const settings =
    feedback === 'card'
      ? { scale: 0.978, opacity: 0.94 }
      : feedback === 'chip'
        ? { scale: 0.955, opacity: 0.9 }
        : feedback === 'subtle'
          ? { scale: 0.965, opacity: 0.88 }
          : { scale: 0.975, opacity: 0.9 }
  const animate = (toValue) =>
    Animated.spring(press, {
      toValue,
      speed: toValue ? 32 : 24,
      bounciness: toValue ? 2 : 5,
      useNativeDriver: true,
    }).start()
  const animatedStyle = {
    opacity: press.interpolate({ inputRange: [0, 1], outputRange: [1, settings.opacity] }),
    transform: [
      { scale: press.interpolate({ inputRange: [0, 1], outputRange: [1, settings.scale] }) },
    ],
  }
  if (Platform.OS === 'android')
    return (
      <Pressable
        {...props}
        disabled={disabled}
        android_ripple={{
          color: materialTheme(activeTheme).ripple,
          foreground: true,
        }}
        style={[
          style,
          { overflow: 'hidden', borderRadius: StyleSheet.flatten(style)?.borderRadius ?? 16 },
        ]}
        onPressIn={onPressIn}
        onPressOut={onPressOut}
      >
        {children}
      </Pressable>
    )
  return (
    <AnimatedPressable
      {...props}
      disabled={disabled}
      style={[style, animatedStyle]}
      onPressIn={(event) => {
        if (!disabled) animate(1)
        onPressIn?.(event)
      }}
      onPressOut={(event) => {
        if (!disabled) animate(0)
        onPressOut?.(event)
      }}
    >
      {children}
    </AnimatedPressable>
  )
}

// Overview and first-run dashboard.
function Overview({
  data,
  profile,
  setProfile,
  setForm,
  openCapture,
  setTab,
  setSection,
  selectedMonth,
  monthDataReady,
  wrapped,
  user,
}) {
  const currency = profile.currency || 'GHS'
  const saved = data.goals.reduce((sum, goal) => sum + Number(goal.saved_amount || 0), 0)
  const recordedNet = Number(data.totals.totalIncome || 0) - Number(data.totals.totalExpenses || 0)
  const activeReminders = data.recurring
    .filter((item) => item.is_active && item.next_due_date)
    .sort((a, b) => a.next_due_date.localeCompare(b.next_due_date))
  const dueCount = activeReminders.filter((item) => item.next_due_date <= today()).length
  const nextReminder = activeReminders[0]
  const savingsSummary = data.goalsUnavailable
    ? 'Savings totals unavailable'
    : data.goals.length
      ? `${money(saved, currency)} saved across ${data.goals.length} ${data.goals.length === 1 ? 'goal' : 'goals'}`
      : 'Set your first savings target'
  const remindersSummary = data.recurringUnavailable
    ? 'Reminders are unavailable'
    : dueCount
      ? `${dueCount} ${dueCount === 1 ? 'reminder' : 'reminders'} due · Review and confirm`
      : nextReminder
        ? `${nextReminder.description} · ${humanDate(nextReminder.next_due_date)}`
        : 'Set a reminder for your next bill'
  const openGoals = () => {
    setTab('More')
    setSection('Savings goals')
  }
  const openRecurring = () => {
    setTab('More')
    setSection('Recurring reminders')
  }
  return (
    <>
      <View style={styles.walletCard}>
        <View pointerEvents="none" style={styles.walletOrb} />
        <View pointerEvents="none" style={styles.walletOrbSmall} />
        <View style={styles.walletTopline}>
          <Text style={styles.walletLabel}>RECORDED NET BALANCE</Text>
          <View style={styles.walletBadge}>
            <Text style={styles.walletBadgeText}>All time</Text>
          </View>
        </View>
        <Text
          numberOfLines={1}
          adjustsFontSizeToFit
          minimumFontScale={0.65}
          style={styles.walletAmount}
        >
          {money(recordedNet, currency)}
        </Text>
        <View style={styles.walletFooter}>
          <Text style={styles.walletNote}>
            Income minus recorded expenses.{'\n'}This is not a bank balance.
          </Text>
          <FluidPressable
            feedback="subtle"
            accessibilityRole="button"
            accessibilityLabel="View all transactions"
            onPress={() => setTab('Activity')}
            style={styles.walletViewAction}
          >
            <Icon name="arrow-up-right" size={19} color="#d8edab" />
          </FluidPressable>
        </View>
      </View>
      <View style={styles.monthSummaryHeading}>
        <Text style={styles.monthSummaryTitle}>
          {selectedMonth === monthNow() ? 'This month' : 'Monthly activity'}
        </Text>
        <Text style={styles.monthSummaryDate}>{monthLabel(selectedMonth)}</Text>
      </View>
      <View style={styles.walletStats}>
        <GlassCard style={styles.walletStat}>
          <View style={styles.statTopline}>
            <View style={styles.statIcon}>
              <Icon name="arrow-down-left" size={15} color={C.green} />
            </View>
            <Text style={styles.walletStatLabel}>Income</Text>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.walletStatValue}>
            {monthDataReady ? money(data.totals.monthIncome, currency) : '—'}
          </Text>
        </GlassCard>
        <GlassCard style={styles.walletStat}>
          <View style={styles.statTopline}>
            <View style={[styles.statIcon, styles.statIconExpense]}>
              <Icon name="arrow-up-right" size={15} color={C.amber} />
            </View>
            <Text style={styles.walletStatLabel}>Spending</Text>
          </View>
          <Text numberOfLines={1} adjustsFontSizeToFit style={styles.walletStatValue}>
            {monthDataReady ? money(data.totals.monthExpenses, currency) : '—'}
          </Text>
        </GlassCard>
      </View>
      <View style={styles.quickActions}>
        <QuickAction icon="minus" label="Expense" onPress={openCapture} />
        <QuickAction
          icon="plus"
          label="Income"
          onPress={() =>
            setForm({ kind: 'transaction', initial: { type: 'income', transactionDate: today() } })
          }
          income
        />
        <QuickAction icon="budgets" label="Budget" onPress={() => setTab('Budgets')} />
        <QuickAction icon="goals" label="Save" onPress={openGoals} />
      </View>
      <MobileFirstRun
        data={data}
        profile={profile}
        setProfile={setProfile}
        user={user}
        wrapped={wrapped}
      />
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Recent activity</Text>
        <FluidPressable
          feedback="subtle"
          accessibilityRole="button"
          accessibilityLabel="See all transactions"
          hitSlop={12}
          onPress={() => setTab('Activity')}
        >
          <Text style={styles.link}>See all</Text>
        </FluidPressable>
      </View>
      <GlassCard style={styles.card}>
        {data.recent.length ? (
          data.recent
            .slice(0, 3)
            .map((item, index) => (
              <TransactionRow
                key={item.id}
                item={item}
                currency={currency}
                last={index === Math.min(data.recent.length, 3) - 1}
              />
            ))
        ) : (
          <EmptyState
            title="No activity yet"
            body="Add your first transaction and it will appear here."
          />
        )}
      </GlassCard>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Your plans</Text>
      </View>
      <GlassCard style={styles.overviewPlans}>
        <PredictiveBudgeting
          compact
          embedded
          userId={user.id}
          month={selectedMonth}
          currency={currency}
          refreshKey={data}
          colors={C}
          colorScheme={activeTheme}
          onOpenBudgets={() => setTab('Budgets')}
        />
        <View style={styles.overviewDivider} />
        <OverviewPreview
          icon="goals"
          title="Savings goals"
          summary={savingsSummary}
          onPress={openGoals}
        />
        <View style={styles.overviewDivider} />
        <OverviewPreview
          icon="recurring"
          title="Reminders"
          summary={remindersSummary}
          attention={dueCount > 0 && !data.recurringUnavailable}
          onPress={openRecurring}
        />
      </GlassCard>
    </>
  )
}

function OverviewPreview({ icon, title, summary, attention, onPress }) {
  return (
    <FluidPressable
      feedback="subtle"
      accessibilityRole="button"
      accessibilityLabel={`${title}. ${summary}`}
      onPress={onPress}
      style={styles.overviewPreview}
    >
      <View style={styles.overviewPreviewIcon}>
        <Icon name={icon} size={21} color={C.green} />
      </View>
      <View style={styles.overviewPreviewCopy}>
        <Text style={styles.overviewPreviewTitle}>{title}</Text>
        <Text style={[styles.overviewPreviewSummary, attention && { color: C.amber }]}>
          {summary}
        </Text>
      </View>
      <Icon name="chevron-right" size={18} color={C.muted} />
    </FluidPressable>
  )
}

function QuickAction({ icon, label, onPress, income }) {
  return (
    <FluidPressable
      feedback="card"
      accessibilityRole="button"
      accessibilityLabel={label}
      onPress={onPress}
      style={styles.quickAction}
    >
      <GlassSurface
        colorScheme={activeTheme}
        effectStyle="clear"
        interactive
        style={styles.quickActionIcon}
      >
        <Icon name={icon} size={23} color={income ? C.green : C.ink} />
      </GlassSurface>
      <Text style={styles.quickActionLabel}>{label}</Text>
    </FluidPressable>
  )
}

function MobileFirstRun({ data, profile, setProfile, user, wrapped }) {
  const [expanded, setExpanded] = useState(false)
  const [categoryId, setCategoryId] = useState('')
  const [amount, setAmount] = useState('')
  const [saving, setSaving] = useState(false)
  const alreadyBudgeted = new Set(data.budgets.map((budget) => budget.category_id))
  const categories = data.categories.filter(
    (category) => category.type === 'expense' && !alreadyBudgeted.has(category.id),
  )
  useEffect(() => {
    if (!categories.some((item) => item.id === categoryId)) setCategoryId(categories[0]?.id || '')
  }, [categories, categoryId])
  if (profile.onboarding_completed !== false) return null
  const finish = async () => {
    setSaving(true)
    const result = await wrapped(() =>
      completeOnboarding(user.id, {
        budgetCategoryId: amount ? categoryId : '',
        budgetAmount: amount,
        budgetMonth: `${monthNow()}-01`,
      }),
    )
    if (result?.ok) setProfile((current) => ({ ...current, onboarding_completed: true }))
    setSaving(false)
  }
  if (!expanded)
    return (
      <GlassCard style={styles.overviewPlans}>
        <OverviewPreview
          icon="check"
          title="Finish your setup"
          summary="Choose an optional budget to get started"
          onPress={() => setExpanded(true)}
        />
      </GlassCard>
    )
  return (
    <GlassCard style={styles.onboardingCard}>
      <View style={styles.rowBetween}>
        <Text style={styles.sectionTitle}>Finish your setup</Text>
        <SmallAction title="Close" onPress={() => setExpanded(false)} />
      </View>
      <Text style={styles.rowMeta}>
        Your starter categories are ready. Set an optional budget or finish setup to continue.
      </Text>
      {categories.length ? (
        <>
          <Text style={[styles.fieldLabel, { marginTop: 14 }]}>OPTIONAL BUDGET CATEGORY</Text>
          <View style={styles.choiceWrap}>
            {categories.map((item) => (
              <FluidPressable
                feedback="chip"
                key={item.id}
                onPress={() => setCategoryId(item.id)}
                style={[styles.choiceChip, categoryId === item.id && styles.choiceSelected]}
              >
                <Text
                  style={[styles.choiceText, categoryId === item.id && styles.choiceTextSelected]}
                >
                  {item.name}
                </Text>
              </FluidPressable>
            ))}
          </View>
          <Field
            label="Optional monthly budget"
            value={amount}
            onChangeText={setAmount}
            placeholder="Leave blank to skip"
            keyboardType="decimal-pad"
          />
        </>
      ) : null}
      <PrimaryButton
        title={saving ? 'Saving…' : 'Finish setup'}
        disabled={saving}
        onPress={finish}
      />
    </GlassCard>
  )
}

// Finance workspace pages.
function TransactionsPage({ data, profile, setForm, wrapped, user }) {
  const [filter, setFilter] = useState('all')
  const currency = profile.currency || 'GHS'
  const [more, setMore] = useState(false)
  const [older, setOlder] = useState([])
  useEffect(() => {
    setOlder([])
    setMore(false)
  }, [data.transactions])
  const rows =
    filter === 'all' ? data.transactions : data.transactions.filter((x) => x.type === filter)
  const fullRows = [...rows, ...older.filter((x) => filter === 'all' || x.type === filter)]
  const loadedCount = data.transactions.length + older.length
  const loadMore = async () => {
    setMore(true)
    try {
      const page = await listTransactions(user.id, {}, data.transactions.length + older.length)
      setOlder((old) => [...old, ...page.transactions])
    } catch (e) {
      Alert.alert('Could not load more', friendlyError(e))
    } finally {
      setMore(false)
    }
  }
  return (
    <>
      <View style={styles.actionLine}>
        <Text style={styles.mutedSmall}>
          {filter === 'all'
            ? `${fullRows.length} of ${data.transactionCount} transactions`
            : `${fullRows.length} ${filter === 'expense' ? 'expenses' : 'income records'}`}
        </Text>
        <PrimaryButton
          compact
          title="＋ Add"
          onPress={() =>
            setForm({ kind: 'transaction', initial: { type: 'expense', transactionDate: today() } })
          }
        />
      </View>
      <View style={styles.filters}>
        {['all', 'expense', 'income'].map((item) => (
          <FluidPressable
            feedback="chip"
            key={item}
            onPress={() => setFilter(item)}
            style={[styles.filterPill, filter === item && styles.filterActive]}
          >
            <Text style={[styles.filterText, filter === item && styles.filterTextActive]}>
              {item === 'all' ? 'All' : item === 'expense' ? 'Expenses' : 'Income'}
            </Text>
          </FluidPressable>
        ))}
      </View>
      <GlassCard style={styles.card}>
        {fullRows.length ? (
          fullRows.map((item) => (
            <TransactionRow
              key={item.id}
              item={item}
              currency={currency}
              actions={
                <>
                  <SmallAction
                    title="Edit"
                    onPress={() =>
                      setForm({
                        kind: 'transaction',
                        record: item,
                        initial: {
                          type: item.type,
                          amount: String(item.amount),
                          description: item.description || '',
                          categoryId: item.category_id,
                          walletId: item.wallet_id || '',
                          transactionDate: item.transaction_date,
                        },
                      })
                    }
                  />
                  <SmallAction
                    danger
                    title="Delete"
                    onPress={() =>
                      Alert.alert('Delete transaction?', 'This cannot be undone.', [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () => wrapped(() => deleteTransaction(user.id, item.id)),
                        },
                      ])
                    }
                  />
                </>
              }
            />
          ))
        ) : (
          <EmptyState
            title="No transactions found"
            body="Add income or an expense to start tracking."
          />
        )}
      </GlassCard>
      {loadedCount < data.transactionCount ? (
        <PrimaryButton
          title={more ? 'Loading…' : 'Load more transactions'}
          onPress={loadMore}
          disabled={more}
        />
      ) : null}
    </>
  )
}

const BUDGET_COLORS = [
  '#6f916d',
  '#b39358',
  '#7186a2',
  '#b97c70',
  '#9382a8',
  '#5d9591',
  '#ad8968',
  '#82955b',
]

function BudgetRing({ percent, color = C.green2, label }) {
  const size = 204
  const center = size / 2
  const radius = 87
  const segments = 24
  const lit = Math.round(Math.max(0, Math.min(percent, 1)) * segments)
  return (
    <View
      accessible
      accessibilityRole="image"
      accessibilityLabel={label || `${Math.round(percent * 100)} percent of budget spent`}
      style={styles.budgetRing}
    >
      <View style={styles.budgetRingTrack} />
      {Array.from({ length: segments }, (_, index) => {
        const angle = (index / segments) * Math.PI * 2 - Math.PI / 2
        const tickSize = 6
        const tickLength = 11
        const left = center + Math.cos(angle) * radius - tickSize / 2
        const top = center + Math.sin(angle) * radius - tickLength / 2
        return (
          <View
            key={index}
            style={[
              styles.budgetRingTick,
              {
                left,
                top,
                backgroundColor: index < lit ? color : C.line,
                transform: [{ rotate: `${(angle * 180) / Math.PI + 90}deg` }],
              },
            ]}
          />
        )
      })}
      <View style={styles.budgetRingCenter}>
        <Text style={styles.budgetRingPercent}>{Math.round(percent * 100)}%</Text>
        <Text style={styles.budgetRingCaption}>budget spent</Text>
      </View>
    </View>
  )
}

function BudgetsPage({
  data,
  profile,
  setForm,
  wrapped,
  user,
  selectedMonth,
  setSelectedMonth,
  monthDataReady,
  error,
}) {
  const currency = profile.currency || 'GHS'
  const totalBudget = data.budgets.reduce((sum, item) => sum + Number(item.amount || 0), 0)
  const totalSpent = data.budgets.reduce(
    (sum, item) => sum + Number(data.spent[item.category_id] || 0),
    0,
  )
  const ratio = totalBudget > 0 ? totalSpent / totalBudget : 0
  const remaining = totalBudget - totalSpent
  const editBudget = (item) =>
    setForm({
      kind: 'budget',
      record: item,
      initial: {
        budgetMonth: item.budget_month.slice(0, 7),
        amount: String(item.amount),
        categoryId: item.category_id,
      },
    })
  const deleteBudgetRow = (item) =>
    Alert.alert('Delete budget?', 'Your transactions will remain unchanged.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => wrapped(() => deleteBudget(user.id, item.id)),
      },
    ])
  if (!monthDataReady)
    return (
      <>
        <MonthChooser month={selectedMonth} onChange={setSelectedMonth} />
        <MonthDataStatus month={selectedMonth} error={error} />
      </>
    )
  return (
    <>
      <MonthChooser month={selectedMonth} onChange={setSelectedMonth} />
      <GlassCard style={styles.budgetSummaryCard}>
        <View style={styles.budgetSummaryTop}>
          <BudgetRing
            percent={ratio}
            color={ratio >= 1 ? C.red : ratio >= 0.8 ? C.amber : C.green2}
            label={`Overall budget: ${Math.round(ratio * 100)} percent spent`}
          />
          <View style={styles.budgetSummaryDetails}>
            <Text style={styles.budgetSummaryEyebrow}>SPENT FROM MONTHLY BUDGET</Text>
            <Text numberOfLines={1} adjustsFontSizeToFit style={styles.budgetSummarySpent}>
              {money(totalSpent, currency)}
            </Text>
            <Text style={styles.budgetSummaryOf}>of {money(totalBudget, currency)} planned</Text>
            <Text
              style={[
                styles.budgetSummaryState,
                ratio >= 1 ? styles.negative : ratio >= 0.8 ? styles.budgetWarning : null,
              ]}
            >
              {totalBudget <= 0
                ? 'Add a budget to track your plan'
                : ratio > 1
                  ? `${money(Math.abs(remaining), currency)} over limit`
                  : `${money(Math.max(remaining, 0), currency)} remaining`}
            </Text>
          </View>
        </View>
        <View style={styles.budgetSummaryDivider} />
        <View style={styles.budgetSummaryBottom}>
          <View style={styles.budgetSummaryMetric}>
            <View
              style={[styles.budgetMetricDot, { backgroundColor: ratio >= 1 ? C.red : C.ink }]}
            />
            <View>
              <Text style={styles.budgetMetricLabel}>SPENT</Text>
              <Text numberOfLines={1} style={styles.budgetMetricValue}>
                {money(totalSpent, currency)}
              </Text>
            </View>
          </View>
          <View style={styles.budgetSummaryMetric}>
            <View style={[styles.budgetMetricDot, { backgroundColor: C.green2 }]} />
            <View>
              <Text style={styles.budgetMetricLabel}>
                {remaining < 0 ? 'OVER LIMIT' : 'REMAINING'}
              </Text>
              <Text numberOfLines={1} style={styles.budgetMetricValue}>
                {money(Math.max(remaining, 0), currency)}
              </Text>
            </View>
          </View>
        </View>
      </GlassCard>
      <PredictiveBudgeting
        userId={user.id}
        month={selectedMonth}
        currency={currency}
        refreshKey={data}
        colors={C}
        colorScheme={activeTheme}
      />
      <View style={styles.sectionHeading}>
        <View>
          <Text style={styles.sectionTitle}>Category budgets</Text>
          <Text style={styles.rowMeta}>
            {data.budgets.length} monthly spending {data.budgets.length === 1 ? 'limit' : 'limits'}
          </Text>
        </View>
        <PrimaryButton
          compact
          title="＋ Budget"
          onPress={() =>
            setForm({ kind: 'budget', initial: { budgetMonth: selectedMonth, amount: '' } })
          }
        />
      </View>
      {data.budgets.length ? (
        data.budgets.map((item, index) => {
          const spent = Number(data.spent[item.category_id] || 0)
          const itemRatio = spent / Number(item.amount || 1)
          const color = BUDGET_COLORS[index % BUDGET_COLORS.length]
          return (
            <GlassCard key={item.id} style={styles.budgetCategoryCard}>
              <View style={styles.rowBetween}>
                <View style={styles.budgetCategoryMain}>
                  <View style={[styles.budgetCategoryIcon, { backgroundColor: `${color}20` }]}>
                    <Icon name={categoryIcon(item.category?.name)} size={19} color={color} />
                  </View>
                  <View style={{ flex: 1 }}>
                    <Text numberOfLines={1} style={styles.rowTitle}>
                      {item.category?.name || 'Category'}
                    </Text>
                    <Text style={styles.rowMeta}>
                      {money(spent, currency)} spent · {money(item.amount, currency)} limit
                    </Text>
                  </View>
                </View>
                <View style={styles.inlineActions}>
                  <SmallAction title="Edit" onPress={() => editBudget(item)} />
                  <SmallAction danger title="Delete" onPress={() => deleteBudgetRow(item)} />
                </View>
              </View>
              <Progress
                value={itemRatio}
                danger={itemRatio >= 1}
                warning={itemRatio >= 0.8 && itemRatio < 1}
              />
              <View style={styles.rowBetween}>
                <Text
                  style={[
                    styles.budgetStatus,
                    itemRatio >= 1
                      ? styles.negative
                      : itemRatio >= 0.8
                        ? styles.budgetWarning
                        : null,
                  ]}
                >
                  {itemRatio > 1
                    ? `${money(spent - item.amount, currency)} over limit`
                    : itemRatio >= 1
                      ? 'Limit reached'
                      : itemRatio >= 0.8
                        ? `${Math.round(itemRatio * 100)}% used · approaching limit`
                        : `${Math.round(itemRatio * 100)}% used`}
                </Text>
                <Text style={styles.budgetStatus}>
                  {Math.round(Math.max(0, Number(item.amount) - spent)) > 0
                    ? `${money(Math.max(0, Number(item.amount) - spent), currency)} left`
                    : ''}
                </Text>
              </View>
            </GlassCard>
          )
        })
      ) : (
        <GlassCard style={styles.card}>
          <EmptyState
            title="Plan your monthly spending"
            body="Set a limit for a category and see what remains as you log expenses."
          />
          <PrimaryButton
            title="＋ Create your first budget"
            onPress={() =>
              setForm({ kind: 'budget', initial: { budgetMonth: selectedMonth, amount: '' } })
            }
          />
        </GlassCard>
      )}
    </>
  )
}

function SavingsBalanceSummary({ data, currency, selectedMonth }) {
  const saved = data.goals.reduce((sum, goal) => sum + Number(goal.saved_amount || 0), 0)
  const recordedNet = Number(data.totals.totalIncome || 0) - Number(data.totals.totalExpenses || 0)
  const transfersCents = data.goals.reduce(
    (sum, goal) =>
      sum +
      (goal.movements || [])
        .filter((movement) => movement.movement_date?.slice(0, 7) === selectedMonth)
        .reduce(
          (goalTotal, movement) =>
            goalTotal +
            (movement.direction === 'contribution' ? 1 : -1) *
              Math.round(Number(movement.amount || 0) * 100),
          0,
        ),
    0,
  )
  const transfersLabel =
    transfersCents > 0
      ? `Moved into goals · ${money(transfersCents / 100, currency)}`
      : transfersCents < 0
        ? `Net withdrawn from goals · ${money(Math.abs(transfersCents) / 100, currency)}`
        : 'No goal transfers'
  return (
    <GlassCard style={styles.card}>
      <Text style={styles.fieldLabel}>ESTIMATED CASH OUTSIDE GOALS</Text>
      <Text style={styles.sectionTitle}>{money(recordedNet - saved, currency)}</Text>
      <Text style={styles.rowMeta}>
        {money(recordedNet, currency)} recorded net − {money(saved, currency)} in goals. Estimate
        only; not a bank balance.
      </Text>
      <Text style={[styles.rowMeta, { marginTop: 8 }]}>
        {monthLabel(selectedMonth)} · {transfersLabel}
      </Text>
    </GlassCard>
  )
}

function SavingsGoalsPage({ data, profile, setForm, wrapped, user, selectedMonth }) {
  const currency = profile.currency || 'GHS'
  return (
    <>
      {data.goalsUnavailable ? (
        <Notice
          text={
            data.goalsError || 'Savings goal transfers could not be loaded. Refresh to try again.'
          }
        />
      ) : null}
      <View style={styles.actionLine}>
        <Text style={styles.mutedSmall}>
          {data.goalsUnavailable
            ? 'Savings goals unavailable'
            : `${data.goals.length} savings goals · progress comes from transfers`}
        </Text>
        <PrimaryButton
          compact
          title="＋ Goal"
          disabled={data.goalsUnavailable}
          onPress={() =>
            setForm({
              kind: 'savings goal',
              initial: { name: '', targetAmount: '', targetDate: '' },
            })
          }
        />
      </View>
      {!data.goalsUnavailable && (
        <SavingsBalanceSummary data={data} currency={currency} selectedMonth={selectedMonth} />
      )}
      {data.goalsUnavailable ? null : data.goals.length ? (
        data.goals.map((goal) => {
          const saved = Number(goal.saved_amount)
          const target = Number(goal.target_amount)
          const ratio = target ? Math.min(saved / target, 1) : 0
          return (
            <GlassCard key={goal.id} style={styles.card}>
              <View style={[styles.sectionHeading, { marginTop: 9 }]}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.sectionTitle}>{goal.name}</Text>
                  <Text style={styles.rowMeta}>
                    {goal.target_date
                      ? `Target · ${humanDate(goal.target_date)}`
                      : 'No target date'}
                  </Text>
                </View>
                <Text style={styles.budgetStatus}>{Math.round(ratio * 100)}%</Text>
              </View>
              <Progress value={ratio} />
              <View style={[styles.rowBetween, { marginTop: 9 }]}>
                <Text style={styles.rowMeta}>{money(saved, currency)} saved</Text>
                <Text style={styles.rowMeta}>
                  {money(Math.max(0, target - saved), currency)} to go
                </Text>
              </View>
              <View style={[styles.inlineActions, { justifyContent: 'flex-end', marginTop: 10 }]}>
                <SmallAction
                  title="Add money"
                  onPress={() =>
                    setForm({
                      kind: 'savings movement',
                      initial: {
                        goalId: goal.id,
                        direction: 'contribution',
                        amount: '',
                        movementDate: today(),
                        note: '',
                      },
                    })
                  }
                />
                <SmallAction
                  title="Withdraw"
                  onPress={() =>
                    setForm({
                      kind: 'savings movement',
                      initial: {
                        goalId: goal.id,
                        direction: 'withdrawal',
                        amount: '',
                        movementDate: today(),
                        note: '',
                      },
                    })
                  }
                />
                <SmallAction
                  title="Edit goal"
                  onPress={() =>
                    setForm({
                      kind: 'savings goal',
                      record: goal,
                      initial: {
                        name: goal.name,
                        targetAmount: String(goal.target_amount),
                        targetDate: goal.target_date || '',
                      },
                    })
                  }
                />
                <SmallAction
                  danger
                  title="Delete"
                  onPress={() =>
                    Alert.alert(
                      'Delete savings goal?',
                      'The goal and its transfer history will be removed.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Delete',
                          style: 'destructive',
                          onPress: () => wrapped(() => deleteSavingsGoal(user.id, goal.id)),
                        },
                      ],
                    )
                  }
                />
              </View>
              {goal.movements?.slice(0, 2).map((movement) => (
                <Text key={movement.id} style={styles.rowMeta}>
                  {movement.direction === 'contribution' ? 'Added' : 'Withdrew'}{' '}
                  {money(movement.amount, currency)} · {humanDate(movement.movement_date)}
                </Text>
              ))}
            </GlassCard>
          )
        })
      ) : (
        <GlassCard style={styles.card}>
          <EmptyState
            title="Start with one goal"
            body="Create a savings target, then track it with transfers in and out."
          />
        </GlassCard>
      )}
    </>
  )
}

function InsightsPage({
  data,
  profile,
  selectedMonth,
  setSelectedMonth,
  monthDataReady,
  error,
  user,
  openCapture,
}) {
  const currency = profile.currency || 'GHS'
  const max = Math.max(...data.trend.map((x) => Math.max(x.income, x.expenses)), 1)
  if (!monthDataReady)
    return (
      <>
        <MonthChooser month={selectedMonth} onChange={setSelectedMonth} />
        <MonthDataStatus month={selectedMonth} error={error} />
      </>
    )
  return (
    <>
      <MonthChooser month={selectedMonth} onChange={setSelectedMonth} />
      <View style={styles.metricGrid}>
        <Metric
          label="ALL-TIME INCOME"
          value={money(data.totals.totalIncome, currency)}
          tint="green"
        />
        <Metric
          label="ALL-TIME SPENDING"
          value={money(data.totals.totalExpenses, currency)}
          tint="rose"
        />
      </View>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Six month cash flow</Text>
      </View>
      <GlassCard style={styles.card}>
        <View style={styles.legend}>
          <Text style={styles.legendIncome}>● Income</Text>
          <Text style={styles.legendExpense}>● Expenses</Text>
        </View>
        <View style={styles.chart}>
          {data.trend.map((row) => (
            <View key={row.month} style={styles.chartColumn}>
              <View style={styles.barPair}>
                <View
                  style={[
                    styles.bar,
                    styles.barIncome,
                    { height: Math.max(5, (row.income / max) * 116) },
                  ]}
                />
                <View
                  style={[
                    styles.bar,
                    styles.barExpense,
                    { height: Math.max(5, (row.expenses / max) * 116) },
                  ]}
                />
              </View>
              <Text style={styles.chartLabel}>
                {new Date(`${row.month}T12:00:00Z`).toLocaleDateString('en', {
                  month: 'short',
                  timeZone: 'UTC',
                })}
              </Text>
            </View>
          ))}
        </View>
      </GlassCard>
      <View style={styles.sectionHeading}>
        <Text style={styles.sectionTitle}>Largest expenses in {monthLabel(selectedMonth)}</Text>
      </View>
      <GlassCard style={styles.card}>
        {data.biggest.length ? (
          data.biggest.map((item) => (
            <View key={item.id} style={styles.rankRow}>
              <View style={styles.rankDot}>
                <Icon name={categoryIcon(item.category)} size={19} color={C.green} />
              </View>
              <View style={{ flex: 1 }}>
                <Text style={styles.rowTitle}>{item.description || item.category}</Text>
                <Text style={styles.rowMeta}>
                  {item.category} · {humanDate(item.date)}
                </Text>
              </View>
              <Text style={[styles.amount, styles.negative]}>{money(item.amount, currency)}</Text>
            </View>
          ))
        ) : (
          <EmptyState
            title="No expenses this month"
            body="Expenses will appear here as you record them."
          />
        )}
      </GlassCard>
      <SpendingCoach
        userId={user.id}
        currency={currency}
        categories={data.categories}
        goals={data.goals}
        colors={activeTheme === 'dark' ? DARK_C : LIGHT_C}
        refreshVersion={data}
        onCatchUp={openCapture}
      />
    </>
  )
}

function MonthChooser({ month, onChange }) {
  return (
    <GlassSurface colorScheme={activeTheme} style={styles.monthChooser}>
      <View style={styles.monthChooserRow}>
        <FluidPressable
          feedback="subtle"
          accessibilityRole="button"
          accessibilityLabel="Previous month"
          onPress={() => onChange(shiftMonth(month, -1))}
          style={styles.monthArrow}
        >
          <Icon name="chevron-left" size={19} color={C.green} />
        </FluidPressable>
        <Text accessibilityLiveRegion="polite" style={styles.monthText}>
          {monthLabel(month)}
        </Text>
        <FluidPressable
          feedback="subtle"
          accessibilityRole="button"
          accessibilityLabel="Next month"
          onPress={() => onChange(shiftMonth(month, 1))}
          style={styles.monthArrow}
        >
          <Icon name="chevron-right" size={19} color={C.green} />
        </FluidPressable>
      </View>
    </GlassSurface>
  )
}

function MonthDataStatus({ month, error }) {
  if (!error) return <Skeleton label={`Loading ${monthLabel(month)}…`} colors={C} />
  return (
    <GlassCard style={styles.monthLoading}>
      <Text accessibilityLiveRegion="polite" style={styles.muted}>
        {error
          ? `Could not load ${monthLabel(month)}. Tap Refresh to try again.`
          : `Loading ${monthLabel(month)}…`}
      </Text>
    </GlassCard>
  )
}

function CategoriesPage({ data, setForm, wrapped, user }) {
  return (
    <>
      <View style={styles.actionLine}>
        <Text style={styles.mutedSmall}>{data.categories.length} personal categories</Text>
        <PrimaryButton
          compact
          title="＋ Category"
          onPress={() => setForm({ kind: 'category', initial: { type: 'expense', name: '' } })}
        />
      </View>
      {['expense', 'income'].map((type) => (
        <View key={type}>
          <View style={styles.sectionHeading}>
            <Text style={styles.sectionTitle}>{type === 'expense' ? 'Expenses' : 'Income'}</Text>
          </View>
          <GlassCard style={styles.card}>
            {data.categories
              .filter((x) => x.type === type)
              .map((item) => (
                <View key={item.id} style={styles.rowBetween}>
                  <Text style={styles.rowTitle}>{item.name}</Text>
                  <View style={styles.inlineActions}>
                    <SmallAction
                      title="Edit"
                      onPress={() =>
                        setForm({
                          kind: 'category',
                          record: item,
                          initial: { name: item.name, type: item.type },
                        })
                      }
                    />
                    <SmallAction
                      danger
                      title="Delete"
                      onPress={() =>
                        Alert.alert(
                          'Delete category?',
                          'Categories used by transactions or budgets cannot be deleted.',
                          [
                            { text: 'Cancel', style: 'cancel' },
                            {
                              text: 'Delete',
                              style: 'destructive',
                              onPress: () => wrapped(() => deleteCategory(user.id, item.id)),
                            },
                          ],
                        )
                      }
                    />
                  </View>
                </View>
              ))}
          </GlassCard>
        </View>
      ))}
    </>
  )
}

function PasswordRecoveryCard({ email }) {
  const [sending, setSending] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')
  async function send() {
    if (sending) return
    setSending(true)
    setError('')
    setMessage('')
    try {
      const { error: failure } = await supabase.auth.resetPasswordForEmail(email, {
        redirectTo: Linking.createURL('auth/callback'),
      })
      if (failure) throw failure
      setMessage(
        'Check your email for a password reset link. Open it on this device to choose a new password.',
      )
    } catch (failure) {
      setError(authErrorMessage(failure))
    } finally {
      setSending(false)
    }
  }
  return (
    <GlassCard style={styles.card}>
      <Text style={styles.sectionTitle}>Password & security</Text>
      <Text style={styles.rowMeta}>Send a secure reset link to {email}.</Text>
      {!!message && <Notice success text={message} />}
      {!!error && <Notice text={error} />}
      <PrimaryButton
        title={sending ? 'Sending…' : message ? 'Send another reset link' : 'Reset password'}
        disabled={sending || !email}
        onPress={send}
      />
    </GlassCard>
  )
}

function SettingsPage({
  profile,
  setProfile,
  wrapped,
  user,
  signOut,
  theme,
  setTheme,
  onDataReset,
}) {
  const [name, setName] = useState(profile.full_name)
  const [currency, setCurrency] = useState(profile.currency || 'GHS')
  useEffect(() => {
    setName(profile.full_name)
    setCurrency(profile.currency || 'GHS')
  }, [profile])
  return (
    <>
      <GlassCard style={styles.card}>
        <Text style={styles.sectionTitle}>Appearance</Text>
        <Text style={styles.rowMeta}>Choose a theme for SpendWise</Text>
        <View style={styles.themeChoices}>
          {[
            ['light', 'Light'],
            ['dark', 'Dark'],
          ].map(([value, label]) => (
            <FluidPressable
              key={value}
              accessibilityRole="button"
              accessibilityState={{ selected: theme === value }}
              feedback="chip"
              onPress={() => setTheme(value)}
              style={[styles.themeChoice, theme === value && styles.themeChoiceSelected]}
            >
              <View style={styles.buttonContent}>
                <Icon
                  name={value === 'light' ? 'sun' : 'moon'}
                  size={18}
                  color={theme === value ? C.green : C.muted}
                />
                <Text
                  style={[
                    styles.themeChoiceText,
                    theme === value && styles.themeChoiceTextSelected,
                  ]}
                >
                  {label}
                </Text>
              </View>
            </FluidPressable>
          ))}
        </View>
      </GlassCard>
      <GlassCard style={styles.card}>
        <Text style={styles.sectionTitle}>Personal details</Text>
        <Field
          label="Full name"
          value={name}
          onChangeText={setName}
          placeholder="Your name"
          autoCapitalize="words"
        />
        <Text style={styles.fieldLabel}>DISPLAY CURRENCY</Text>
        <View style={styles.currencyChoices}>
          {['GHS', 'USD', 'EUR', 'GBP'].map((c) => (
            <FluidPressable
              feedback="chip"
              key={c}
              onPress={() => setCurrency(c)}
              style={[styles.currencyChoice, currency === c && styles.currencySelected]}
            >
              <Text style={[styles.currencyText, currency === c && styles.currencyTextSelected]}>
                {c}
              </Text>
            </FluidPressable>
          ))}
        </View>
        <PrimaryButton
          title="Save profile"
          onPress={() =>
            wrapped(async () => {
              const data = await updateProfile(user.id, { fullName: name, currency })
              setProfile(data)
            })
          }
        />
      </GlassCard>
      <PasswordRecoveryCard email={user.email} />
      <GlassCard style={[styles.card, styles.accountCard]}>
        <Text style={styles.sectionTitle}>Account</Text>
        <Text style={styles.rowMeta}>{user.email}</Text>
        <FluidPressable feedback="button" style={styles.signOutButton} onPress={signOut}>
          <Text style={styles.signOutText}>Sign out</Text>
        </FluidPressable>
      </GlassCard>
      <ResetDataCard key={user.id} userId={user.id} colors={C} onReset={onDataReset} />
    </>
  )
}

function RecurringPage({ data, profile, setForm, wrapped, user }) {
  const currency = profile.currency || 'GHS'
  const active = data.recurring.filter((item) => item.is_active)
  const paused = data.recurring.filter((item) => !item.is_active)
  const act = async (item, action) => {
    const result = await wrapped(() => recordRecurringOccurrence(user.id, item.id, action))
    if (result?.ok)
      Alert.alert(
        action === 'log' ? 'Transaction recorded' : 'Reminder skipped',
        action === 'log'
          ? `${item.description} was added to today’s activity.`
          : 'No transaction was added.',
      )
  }
  const edit = (item) =>
    setForm({
      kind: 'recurring',
      record: item,
      initial: {
        type: item.type,
        description: item.description,
        amount: String(item.amount),
        categoryId: item.category_id,
        frequency: item.frequency,
        nextDueDate: item.next_due_date,
        isActive: item.is_active,
      },
    })
  const remove = (item) =>
    Alert.alert('Delete reminder?', `Logged transactions will remain.`, [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: () => wrapped(() => deleteRecurringItem(user.id, item.id)),
      },
    ])
  return (
    <>
      {data.recurringUnavailable ? (
        <Notice text="Recurring reminders are temporarily unavailable. Please try again later." />
      ) : null}
      <View style={styles.actionLine}>
        <Text style={styles.mutedSmall}>
          {active.length} active · {paused.length} paused
        </Text>
        <PrimaryButton
          compact
          title="＋ Reminder"
          onPress={() =>
            setForm({
              kind: 'recurring',
              initial: {
                type: 'expense',
                description: '',
                amount: '',
                categoryId: '',
                frequency: 'monthly',
                nextDueDate: today(),
                isActive: true,
              },
            })
          }
        />
      </View>
      {data.recurring.length ? (
        [...active, ...paused].map((item) => {
          const due = item.is_active && item.next_due_date <= today()
          return (
            <GlassCard key={item.id} style={styles.card}>
              <View style={styles.recurringPreview}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.rowTitle}>{item.description}</Text>
                  <Text style={styles.rowMeta}>
                    {item.category?.name || 'Category'} · {money(item.amount, currency)} ·{' '}
                    {item.frequency === 'weekly' ? 'Weekly' : 'Monthly'} ·{' '}
                    {!item.is_active
                      ? 'Paused'
                      : due
                        ? 'Due now'
                        : `Due ${humanDate(item.next_due_date)}`}
                  </Text>
                </View>
              </View>
              {due ? (
                <View style={[styles.inlineActions, { marginTop: 10 }]}>
                  <SmallAction title="Log today" onPress={() => act(item, 'log')} />
                  <SmallAction title="Skip" onPress={() => act(item, 'skip')} />
                </View>
              ) : null}
              <View style={[styles.inlineActions, { justifyContent: 'flex-end', marginTop: 8 }]}>
                <SmallAction title="Edit" onPress={() => edit(item)} />
                <SmallAction danger title="Delete" onPress={() => remove(item)} />
              </View>
            </GlassCard>
          )
        })
      ) : (
        <GlassCard style={styles.card}>
          <EmptyState
            title="No reminders yet"
            body="Add rent, data, salary, or another regular item. It will only be recorded after you confirm it."
          />
        </GlassCard>
      )}
    </>
  )
}

function MorePage({ onNavigate, onSignOut, email }) {
  const items = [
    ['Wallets', 'Cash, bank, and Mobile Money', 'wallet'],
    ['Statement Imports', 'Monthly bank and MoMo statements', 'reports'],
    ['Purchase planner', 'Plan contributions toward a purchase', 'goals'],
    ['Offline entries', 'Review pending and synced entries', 'recurring'],
    ['Savings goals', 'Track targets and contributions', 'goals'],
    ['Recurring reminders', 'Your bills and income, in view', 'recurring'],
    ['Categories', 'A place for every transaction', 'categories'],
    ['Settings', 'Your profile and preferences', 'settings'],
  ]
  return (
    <>
      <GlassCard style={styles.profileCard}>
        <View style={styles.profileAvatar}>
          <Text style={styles.profileAvatarText}>{(email || 'S').charAt(0).toUpperCase()}</Text>
        </View>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.profileCardLabel}>YOUR ACCOUNT</Text>
          <Text numberOfLines={1} style={styles.profileCardEmail}>
            {email}
          </Text>
        </View>
      </GlassCard>
      <Text style={styles.moreSectionLabel}>YOUR TOOLS</Text>
      <GlassCard style={styles.moreCard}>
        {items.map(([title, hint, icon], index) => (
          <FluidPressable
            feedback="card"
            key={title}
            accessibilityRole="button"
            accessibilityLabel={title}
            style={[styles.moreItem, index === items.length - 1 && styles.moreItemLast]}
            onPress={() => onNavigate(title)}
          >
            <View style={[styles.moreIcon, index % 2 === 1 && styles.moreIconAlternate]}>
              <Icon name={icon} size={21} color={C.green} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.rowTitle}>{title}</Text>
              <Text style={styles.rowMeta}>{hint}</Text>
            </View>
            <Icon name="chevron-right" size={18} color={C.muted} />
          </FluidPressable>
        ))}
      </GlassCard>
      <FluidPressable feedback="button" style={styles.signOutButton} onPress={onSignOut}>
        <Text style={styles.signOutText}>Sign out of your account</Text>
        <Icon name="logout" size={19} color={C.red} />
      </FluidPressable>
      <View style={styles.moreFooter}>
        <Text style={styles.moreFooterBrand}>SpendWise</Text>
      </View>
    </>
  )
}

// Shared create/edit sheet for finance records.
function FinanceModal({ visible, form, setForm, data, wallets = [], onQueue, onSave }) {
  const insets = usePlatformInsets()
  const [draggingSheet, setDraggingSheet] = useState(false)
  const [values, setValues] = useState({})
  const [saving, setSaving] = useState(false)
  const savingRef = useRef(false)
  const [formError, setFormError] = useState('')
  const [expanded, setExpanded] = useState(false)
  const { height: windowHeight } = useWindowDimensions()
  const heightBounds = useRef({ collapsed: windowHeight * 0.62, expanded: windowHeight * 0.94 })
  heightBounds.current = { collapsed: windowHeight * 0.62, expanded: windowHeight * 0.94 }
  const expansion = useRef(new Animated.Value(heightBounds.current.collapsed)).current
  const expansionValue = useRef(heightBounds.current.collapsed)
  const gestureStart = useRef(heightBounds.current.collapsed)
  useEffect(() => {
    setValues(form?.initial || {})
    setDraggingSheet(false)
    setFormError('')
    setExpanded(false)
    expansion.stopAnimation()
    expansionValue.current = heightBounds.current.collapsed
    gestureStart.current = heightBounds.current.collapsed
    expansion.setValue(heightBounds.current.collapsed)
  }, [form, expansion])
  const dragResponder = useRef(null)
  if (!dragResponder.current)
    dragResponder.current = PanResponder.create({
      onStartShouldSetPanResponder: () => !savingRef.current,
      onMoveShouldSetPanResponder: (_, gesture) =>
        !savingRef.current &&
        Math.abs(gesture.dy) > 5 &&
        Math.abs(gesture.dy) > Math.abs(gesture.dx),
      onPanResponderTerminationRequest: () => false,
      onPanResponderTerminate: () => {
        setDraggingSheet(false)
      },
      onPanResponderGrant: () => {
        setDraggingSheet(true)
        expansion.stopAnimation((value) => {
          expansionValue.current = value
          gestureStart.current = value
        })
      },
      onPanResponderMove: (_, gesture) => {
        const next = Math.max(
          0,
          Math.min(heightBounds.current.expanded, gestureStart.current - gesture.dy),
        )
        expansionValue.current = next
        expansion.setValue(next)
      },
      onPanResponderRelease: (_, gesture) => {
        setDraggingSheet(false)
        if (savingRef.current) return
        const midpoint = (heightBounds.current.collapsed + heightBounds.current.expanded) / 2
        if (
          expansionValue.current < heightBounds.current.collapsed * 0.55 ||
          (gesture.dy > 50 && gesture.vy > 0.9)
        ) {
          Animated.timing(expansion, { toValue: 0, duration: 180, useNativeDriver: false }).start(
            ({ finished }) => {
              if (finished) setForm(null)
            },
          )
          return
        }
        const shouldExpand =
          gesture.dy < -25 || gesture.vy < -0.45
            ? true
            : gesture.dy > 25 || gesture.vy > 0.45
              ? false
              : expansionValue.current >= midpoint
        setExpanded(shouldExpand)
        expansionValue.current = shouldExpand
          ? heightBounds.current.expanded
          : heightBounds.current.collapsed
        Animated.spring(expansion, {
          toValue: expansionValue.current,
          useNativeDriver: false,
          tension: 110,
          friction: 19,
        }).start()
      },
    })
  if (!form) return null
  const patch = (key, value) => {
    if (!savingRef.current) setValues((old) => ({ ...old, [key]: value }))
  }
  const kind = form.kind
  const title = `${form.record ? 'Edit' : 'Add'} ${kind === 'recurring' ? 'reminder' : kind}`
  const categories = data.categories.filter((x) =>
    kind === 'budget' ? x.type === 'expense' : x.type === (values.type || 'expense'),
  )
  const save = async () => {
    if (savingRef.current) return
    savingRef.current = true
    setSaving(true)
    setFormError('')
    try {
      const result = await onSave(values)
      if (result?.ok === false) setFormError(result.error)
    } catch (e) {
      setFormError(friendlyError(e))
    } finally {
      savingRef.current = false
      setSaving(false)
    }
  }
  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      statusBarTranslucent={Platform.OS === 'android'}
      navigationBarTranslucent={Platform.OS === 'android'}
      onRequestClose={() => {
        if (!savingRef.current) setForm(null)
      }}
    >
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : undefined}
        style={styles.modalShade}
      >
        <Pressable
          style={styles.modalBackdrop}
          disabled={saving}
          accessibilityLabel="Close form"
          onPress={() => setForm(null)}
        />
        <Animated.View accessibilityViewIsModal style={[styles.modalFrame, { height: expansion }]}>
          <GlassSurface
            colorScheme={activeTheme}
            effectStyle={draggingSheet ? 'clear' : 'regular'}
            intensity={draggingSheet ? 20 : 64}
            style={[styles.modalSheet, { paddingBottom: 25 + insets.bottom }]}
          >
            <View
              {...dragResponder.current.panHandlers}
              accessible
              accessibilityRole="button"
              accessibilityLabel="Resize form"
              accessibilityHint="Swipe up to expand. Swipe down to collapse or close."
              onAccessibilityTap={() => {
                if (savingRef.current) return
                const next = !expanded
                setExpanded(next)
                expansionValue.current = next
                  ? heightBounds.current.expanded
                  : heightBounds.current.collapsed
                Animated.spring(expansion, {
                  toValue: expansionValue.current,
                  useNativeDriver: false,
                  tension: 110,
                  friction: 19,
                }).start()
              }}
              style={styles.modalDragArea}
            >
              <View style={styles.modalHandle} />
            </View>
            <View style={styles.rowBetween}>
              <Text style={styles.modalTitle}>{title}</Text>
              <FluidPressable
                feedback="subtle"
                accessibilityRole="button"
                accessibilityLabel="Close form"
                style={styles.modalCloseButton}
                disabled={saving}
                accessibilityState={{ disabled: saving }}
                onPress={() => setForm(null)}
              >
                <Icon name="close" size={21} color={C.muted} />
              </FluidPressable>
            </View>
            <ScrollView
              style={styles.modalScroll}
              keyboardDismissMode="on-drag"
              keyboardShouldPersistTaps="handled"
              contentContainerStyle={{ paddingBottom: 22 }}
            >
              {kind === 'transaction' && (
                <>
                  <Text style={styles.fieldLabel}>TYPE</Text>
                  <View style={styles.segment}>
                    {['expense', 'income'].map((type) => (
                      <FluidPressable
                        feedback="chip"
                        key={type}
                        onPress={() => {
                          patch('type', type)
                          patch('categoryId', '')
                        }}
                        style={[styles.segmentButton, values.type === type && styles.segmentActive]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            values.type === type && styles.segmentTextActive,
                          ]}
                        >
                          {type === 'expense' ? 'Expense' : 'Income'}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                  <Field
                    label="Amount"
                    value={values.amount || ''}
                    onChangeText={(v) => patch('amount', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                  <Field
                    label="Description"
                    value={values.description || ''}
                    onChangeText={(v) => patch('description', v)}
                    placeholder="What was it for?"
                  />
                  <Field
                    label="Date (YYYY-MM-DD)"
                    value={values.transactionDate || today()}
                    onChangeText={(v) => patch('transactionDate', v)}
                    placeholder={today()}
                  />
                  {categoryPicker(categories, values.categoryId, (v) => patch('categoryId', v))}
                </>
              )}
              {kind === 'transaction' && wallets.length > 0 && (
                <>
                  <Text style={styles.fieldLabel}>WALLET</Text>
                  <View style={styles.choiceWrap}>
                    {wallets.map((wallet) => (
                      <FluidPressable
                        feedback="chip"
                        key={wallet.id}
                        onPress={() => patch('walletId', wallet.id)}
                        style={[
                          styles.choiceChip,
                          values.walletId === wallet.id && styles.choiceSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.choiceText,
                            values.walletId === wallet.id && styles.choiceTextSelected,
                          ]}
                        >
                          {wallet.name}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                </>
              )}
              {kind === 'transaction' && !form.record && onQueue && (
                <SmallAction
                  title="Save offline to sync later"
                  onPress={async () => {
                    setSaving(true)
                    setFormError('')
                    try {
                      await onQueue(values)
                    } catch (queueError) {
                      setFormError(friendlyError(queueError))
                    } finally {
                      setSaving(false)
                    }
                  }}
                />
              )}
              {kind === 'budget' && (
                <>
                  <Field
                    label="Monthly amount"
                    value={values.amount || ''}
                    onChangeText={(v) => patch('amount', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                  <Field
                    label="Month (YYYY-MM)"
                    value={values.budgetMonth || monthNow()}
                    onChangeText={(v) => patch('budgetMonth', v)}
                    placeholder={monthNow()}
                  />
                  {categoryPicker(categories, values.categoryId, (v) => patch('categoryId', v))}
                </>
              )}
              {kind === 'category' && (
                <>
                  <Field
                    label="Category name"
                    value={values.name || ''}
                    onChangeText={(v) => patch('name', v)}
                    placeholder="e.g. Groceries"
                  />
                  <Text style={styles.fieldLabel}>CATEGORY TYPE</Text>
                  <View style={styles.segment}>
                    {['expense', 'income'].map((type) => (
                      <FluidPressable
                        feedback="chip"
                        key={type}
                        onPress={() => patch('type', type)}
                        style={[styles.segmentButton, values.type === type && styles.segmentActive]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            values.type === type && styles.segmentTextActive,
                          ]}
                        >
                          {type === 'expense' ? 'Expense' : 'Income'}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                </>
              )}
              {kind === 'savings goal' && (
                <>
                  <Field
                    label="Goal name"
                    value={values.name || ''}
                    onChangeText={(v) => patch('name', v)}
                    placeholder="e.g. Emergency fund"
                  />
                  <Field
                    label="Target amount"
                    value={values.targetAmount || ''}
                    onChangeText={(v) => patch('targetAmount', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                  <Field
                    label="Target date (YYYY-MM-DD, optional)"
                    value={values.targetDate || ''}
                    onChangeText={(v) => patch('targetDate', v)}
                    placeholder="2026-12-31"
                  />
                </>
              )}
              {kind === 'savings movement' && (
                <>
                  <Text style={styles.fieldLabel}>SAVINGS GOAL</Text>
                  <View style={styles.choiceWrap}>
                    {data.goals.map((goal) => (
                      <FluidPressable
                        feedback="chip"
                        key={goal.id}
                        onPress={() => patch('goalId', goal.id)}
                        style={[
                          styles.choiceChip,
                          values.goalId === goal.id && styles.choiceSelected,
                        ]}
                      >
                        <Text
                          style={[
                            styles.choiceText,
                            values.goalId === goal.id && styles.choiceTextSelected,
                          ]}
                        >
                          {goal.name}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                  <Text style={[styles.fieldLabel, { marginTop: 14 }]}>TRANSFER TYPE</Text>
                  <View style={styles.segment}>
                    {[
                      ['contribution', 'Add money'],
                      ['withdrawal', 'Withdraw'],
                    ].map(([direction, label]) => (
                      <FluidPressable
                        feedback="chip"
                        key={direction}
                        onPress={() => patch('direction', direction)}
                        style={[
                          styles.segmentButton,
                          values.direction === direction && styles.segmentActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            values.direction === direction && styles.segmentTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                  <Field
                    label="Amount"
                    value={values.amount || ''}
                    onChangeText={(v) => patch('amount', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                  <Field
                    label="Date (YYYY-MM-DD)"
                    value={values.movementDate || today()}
                    onChangeText={(v) => patch('movementDate', v)}
                    placeholder={today()}
                  />
                  <Field
                    label="Note (optional)"
                    value={values.note || ''}
                    onChangeText={(v) => patch('note', v)}
                    placeholder="e.g. payday transfer"
                    maxLength={160}
                  />
                  {!data.goals.length ? (
                    <Notice text="Create a savings goal before recording a transfer." />
                  ) : null}
                </>
              )}
              {kind === 'recurring' && (
                <>
                  <Field
                    label="Name"
                    value={values.description || ''}
                    onChangeText={(v) => patch('description', v)}
                    placeholder="e.g. Rent or monthly salary"
                  />
                  <Text style={styles.fieldLabel}>TYPE</Text>
                  <View style={styles.segment}>
                    {['expense', 'income'].map((type) => (
                      <FluidPressable
                        feedback="chip"
                        key={type}
                        onPress={() => {
                          patch('type', type)
                          patch('categoryId', '')
                        }}
                        style={[styles.segmentButton, values.type === type && styles.segmentActive]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            values.type === type && styles.segmentTextActive,
                          ]}
                        >
                          {type === 'expense' ? 'Expense' : 'Income'}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                  <Field
                    label="Amount"
                    value={values.amount || ''}
                    onChangeText={(v) => patch('amount', v)}
                    placeholder="0.00"
                    keyboardType="decimal-pad"
                  />
                  {categoryPicker(categories, values.categoryId, (v) => patch('categoryId', v))}
                  <Text style={styles.fieldLabel}>REPEAT</Text>
                  <View style={styles.segment}>
                    {[
                      ['weekly', 'Weekly'],
                      ['monthly', 'Monthly'],
                    ].map(([frequency, label]) => (
                      <FluidPressable
                        feedback="chip"
                        key={frequency}
                        onPress={() => patch('frequency', frequency)}
                        style={[
                          styles.segmentButton,
                          values.frequency === frequency && styles.segmentActive,
                        ]}
                      >
                        <Text
                          style={[
                            styles.segmentText,
                            values.frequency === frequency && styles.segmentTextActive,
                          ]}
                        >
                          {label}
                        </Text>
                      </FluidPressable>
                    ))}
                  </View>
                  <Field
                    label="Next due date (YYYY-MM-DD)"
                    value={values.nextDueDate || today()}
                    onChangeText={(v) => patch('nextDueDate', v)}
                    placeholder={today()}
                  />
                  {form.record ? (
                    <FluidPressable
                      feedback="chip"
                      onPress={() => patch('isActive', values.isActive === false)}
                      style={styles.recurringActiveToggle}
                    >
                      <View style={styles.buttonContent}>
                        <Icon
                          name={values.isActive === false ? 'pause' : 'check'}
                          size={16}
                          color={C.green}
                        />
                        <Text style={styles.rowTitle}>
                          {values.isActive === false ? 'Paused' : 'Active'}
                        </Text>
                      </View>
                    </FluidPressable>
                  ) : null}
                </>
              )}
              {categories.length === 0 && ['transaction', 'budget', 'recurring'].includes(kind) ? (
                <Notice text="Create a matching category first in More → Categories." />
              ) : null}
              {formError ? <Notice text={formError} /> : null}
              <PrimaryButton
                title={saving ? 'Saving…' : `Save ${kind === 'recurring' ? 'reminder' : kind}`}
                disabled={saving}
                onPress={save}
              />
            </ScrollView>
          </GlassSurface>
        </Animated.View>
      </KeyboardAvoidingView>
    </Modal>
  )
}

// Reusable form and display primitives.
function categoryPicker(categories, selected, onSelect) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={styles.fieldLabel}>CATEGORY</Text>
      <View style={styles.choiceWrap}>
        {categories.map((item) => (
          <FluidPressable
            feedback="chip"
            key={item.id}
            onPress={() => onSelect(item.id)}
            style={[styles.choiceChip, selected === item.id && styles.choiceSelected]}
          >
            <Text style={[styles.choiceText, selected === item.id && styles.choiceTextSelected]}>
              {item.name}
            </Text>
          </FluidPressable>
        ))}
      </View>
    </View>
  )
}
function Field({ label, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <TextInput
        accessibilityLabel={label}
        selectionColor={C.green}
        placeholderTextColor={C.muted}
        style={styles.input}
        {...props}
      />
    </View>
  )
}
function PasswordField({ label, visible, onToggle, ...props }) {
  return (
    <View style={styles.field}>
      <Text style={styles.fieldLabel}>{label}</Text>
      <View style={styles.passwordRow}>
        <TextInput
          accessibilityLabel={label}
          selectionColor={C.green}
          placeholderTextColor={C.muted}
          style={styles.passwordInput}
          secureTextEntry={!visible}
          {...props}
        />
        <FluidPressable
          feedback="subtle"
          accessibilityRole="button"
          accessibilityLabel={visible ? 'Hide password' : 'Show password'}
          accessibilityState={{ selected: visible }}
          onPress={onToggle}
          style={styles.passwordToggle}
        >
          <Icon name={visible ? 'eye-off' : 'eye'} size={19} color={C.muted} />
        </FluidPressable>
      </View>
    </View>
  )
}
function PrimaryButton({ title, onPress, disabled, compact, icon }) {
  const busy =
    !!disabled &&
    /^(Saving|Sending|Loading|Reading|Processing|Importing|Updating|Creating|Signing)/i.test(title)
  const hasAddIcon = title.startsWith('＋')
  const label = hasAddIcon ? title.slice(1).trim() : title
  const iconName = hasAddIcon ? 'plus' : icon
  return (
    <FluidPressable
      feedback="button"
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ disabled: !!disabled, busy }}
      onPress={onPress}
      disabled={disabled}
      style={[
        styles.primaryButton,
        compact && styles.primaryCompact,
        disabled && styles.buttonDisabled,
      ]}
    >
      <View style={styles.buttonContent}>
        {busy ? (
          <ActivityIndicator size="small" color={C.inverse} />
        ) : (
          iconName && <Icon name={iconName} size={compact ? 15 : 18} color={C.inverse} />
        )}
        <Text style={[styles.primaryText, compact && styles.primaryCompactText]}>{label}</Text>
      </View>
    </FluidPressable>
  )
}
function Notice({ text, success, onClose }) {
  return (
    <View accessibilityRole="alert" style={[styles.notice, success && styles.noticeSuccess]}>
      <Text style={[styles.noticeText, success && styles.noticeSuccessText]}>{text}</Text>
      {onClose ? (
        <FluidPressable
          feedback="subtle"
          accessibilityRole="button"
          accessibilityLabel="Dismiss message"
          hitSlop={10}
          onPress={onClose}
        >
          <Icon name="close" size={18} color={C.muted} />
        </FluidPressable>
      ) : null}
    </View>
  )
}
function EmptyState({ title, body }) {
  return (
    <View style={styles.empty}>
      <View style={styles.emptyIcon}>
        <Icon name="wallet" size={24} color={C.green} />
      </View>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  )
}
function TransactionRow({ item, currency, actions, last = false }) {
  const income = item.type === 'income'
  const amount = Number(item.amount) || 0
  return (
    <View style={[styles.transactionRow, last && { borderBottomWidth: 0 }]}>
      <View style={[styles.txIcon, income && styles.txIconIncome]}>
        <Icon
          name={income ? 'arrow-down-left' : 'arrow-up-right'}
          size={19}
          color={income ? C.green : C.amber}
        />
      </View>
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {item.description?.trim() || item.category?.name || 'Transaction'}
        </Text>
        <Text style={styles.rowMeta}>
          {item.category?.name || 'Uncategorized'} · {humanDate(item.transaction_date)}
        </Text>
      </View>
      <View style={styles.txAmountWrap}>
        <Text style={[styles.amount, income ? styles.positive : styles.negative]}>
          {income ? '+' : '−'}
          {money(amount, currency)}
        </Text>
        {actions ? <View style={styles.inlineActions}>{actions}</View> : null}
      </View>
    </View>
  )
}
function SmallAction({ title, onPress, danger }) {
  return (
    <FluidPressable feedback="chip" onPress={onPress} style={styles.smallAction}>
      <Text style={[styles.smallActionText, danger && styles.dangerText]}>{title}</Text>
    </FluidPressable>
  )
}
function Progress({ value, danger, warning }) {
  return (
    <View style={styles.progressTrack}>
      <View
        style={[
          styles.progressFill,
          { width: `${Math.max(0, Math.min(value, 1)) * 100}%` },
          danger && styles.progressDanger,
          warning && styles.progressWarning,
        ]}
      />
    </View>
  )
}
function Metric({ label, value, tint }) {
  return (
    <GlassCard style={styles.metricCard}>
      <View style={[styles.metricDot, tint === 'rose' && styles.metricDotRose]} />
      <Text style={styles.metricLabel}>{label}</Text>
      <Text
        numberOfLines={1}
        adjustsFontSizeToFit
        minimumFontScale={0.7}
        style={styles.metricValue}
      >
        {value}
      </Text>
    </GlassCard>
  )
}

// Theme-specific component styles.
function createStyles(theme) {
  const C = theme === 'dark' ? DARK_C : LIGHT_C
  const dark = theme === 'dark'
  const warm = dark ? '#3a3025' : '#f7f0e4'
  const warmInk = dark ? '#e1bd88' : '#a77e44'
  const dangerSurface = dark ? '#3b2b27' : '#faf0ed'
  const shadow = {
    shadowColor: '#142e20',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: dark ? 0.08 : 0.065,
    shadowRadius: 16,
  }
  const material = materialTheme(theme)
  const controlFill =
    Platform.OS === 'android'
      ? material.surfaceContainer
      : dark
        ? 'rgba(255,255,255,0.045)'
        : 'rgba(255,255,255,0.72)'
  const selectedFill =
    Platform.OS === 'android'
      ? material.primaryContainer
      : dark
        ? 'rgba(139,211,170,0.12)'
        : 'rgba(23,107,80,0.10)'
  const glassLine =
    Platform.OS === 'android'
      ? material.outlineVariant
      : dark
        ? 'rgba(228,255,241,0.14)'
        : 'rgba(37,77,55,0.16)'
  const base = {
    safe: { flex: 1, backgroundColor: C.paper },
    page: { flex: 1 },
    pageContent: {
      width: '100%',
      maxWidth: 760,
      alignSelf: 'center',
      paddingHorizontal: 22,
      paddingBottom: 132,
    },
    ambientBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      overflow: 'hidden',
    },
    ambientGlowTop: {
      position: 'absolute',
      width: 620,
      height: 620,
      borderRadius: 310,
      right: -340,
      top: -250,
      backgroundColor: dark ? '#254638' : '#c5ddcf',
      opacity: dark ? 0.36 : 0.16,
    },
    ambientGlowBottom: {
      position: 'absolute',
      width: 560,
      height: 560,
      borderRadius: 280,
      left: -350,
      bottom: -120,
      backgroundColor: dark ? '#273848' : '#cad9e2',
      opacity: dark ? 0.24 : 0.14,
    },
    topbar: {
      width: '100%',
      maxWidth: 760,
      alignSelf: 'center',
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 22,
      paddingTop: 8,
      paddingBottom: 22,
    },
    brandPill: { flex: 1, minWidth: 0, minHeight: 48, flexDirection: 'row', alignItems: 'center' },
    brandMark: { width: 35, height: 35, marginRight: 9 },
    brandName: {
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 19,
      fontWeight: '800',
      letterSpacing: -0.8,
    },
    brandCaption: {
      fontSize: 11,
      color: C.muted,
      letterSpacing: 1.5,
      marginTop: 3,
      fontWeight: '600',
    },
    toolbarCircle: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: 'transparent',
    },
    avatarText: { color: C.green, fontWeight: '700', fontSize: 16 },
    pageHeading: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 12,
      marginTop: 8,
      marginBottom: 26,
    },
    eyebrow: {
      color: C.green,
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 0.8,
      marginBottom: 9,
    },
    heading: {
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontWeight: '700',
      fontSize: 30,
      letterSpacing: -1.1,
      lineHeight: 37,
    },
    headingSubtitle: { color: C.muted, fontSize: 13, lineHeight: 21, marginTop: 7, maxWidth: 290 },
    walletCard: {
      position: 'relative',
      overflow: 'hidden',
      backgroundColor: C.navy,
      borderRadius: 24,
      padding: 23,
      marginBottom: 22,
      minHeight: 194,
    },
    walletOrb: {
      position: 'absolute',
      width: 220,
      height: 220,
      borderRadius: 120,
      right: -100,
      top: -82,
      borderColor: 'rgba(216,237,171,0.12)',
      borderWidth: 35,
    },
    walletOrbSmall: {
      position: 'absolute',
      width: 240,
      height: 240,
      borderRadius: 130,
      right: -142,
      top: 60,
      borderColor: 'rgba(216,237,171,0.06)',
      borderWidth: 35,
    },
    walletTopline: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 8,
      marginBottom: 22,
    },
    walletLabel: {
      color: '#b4c7ba',
      fontSize: 11,
      letterSpacing: 1.3,
      fontWeight: '600',
      flexShrink: 1,
    },
    walletBadge: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 5,
      backgroundColor: 'rgba(255,255,255,0.08)',
      borderRadius: 20,
      paddingHorizontal: 8,
      paddingVertical: 5,
    },
    walletBadgeText: { color: '#d7e7d8', fontSize: 11, fontWeight: '500' },
    walletAmount: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      color: '#ffffff',
      fontSize: 36,
      fontWeight: '600',
      letterSpacing: -1.2,
      lineHeight: 46,
    },
    walletFooter: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 16,
      marginTop: 19,
    },
    walletNote: { color: '#b6cbbb', fontSize: 11, lineHeight: 16, flex: 1 },
    walletViewAction: {
      width: 36,
      height: 36,
      borderRadius: 18,
      borderWidth: 1,
      borderColor: 'rgba(255,255,255,0.2)',
      alignItems: 'center',
      justifyContent: 'center',
    },
    monthSummaryHeading: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      marginBottom: 12,
    },
    monthSummaryTitle: { color: C.ink, fontSize: 13, fontWeight: '600' },
    monthSummaryDate: { color: C.muted, fontSize: 11 },
    walletStats: { flexDirection: 'row', alignItems: 'stretch', gap: 12, marginBottom: 22 },
    walletStat: {
      flex: 1,
      backgroundColor: 'transparent',
      borderRadius: 18,
      padding: 16,
      ...shadow,
    },
    statTopline: { flexDirection: 'row', alignItems: 'center', gap: 8, marginBottom: 14 },
    statIcon: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      width: 25,
      height: 25,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: controlFill,
    },
    statIconExpense: { backgroundColor: warm },
    walletStatLabel: { color: C.muted, fontSize: 12 },
    walletStatValue: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 20,
      fontWeight: '600',
      letterSpacing: -0.5,
    },
    quickActions: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      gap: 12,
      marginBottom: 23,
      paddingHorizontal: 2,
    },
    quickAction: {
      flex: 1,
      minHeight: 82,
      alignItems: 'center',
      justifyContent: 'center',
      paddingVertical: 1,
    },
    quickActionIcon: {
      width: 49,
      height: 49,
      borderRadius: 17,
      backgroundColor: 'transparent',
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 9,
    },
    quickActionLabel: { color: C.ink, fontSize: 11, fontWeight: '500' },
    sectionHeading: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 10,
      marginTop: 8,
      marginBottom: 14,
    },
    sectionTitle: {
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 17,
      fontWeight: '600',
      letterSpacing: -0.4,
    },
    link: { color: C.green, fontSize: 12, fontWeight: '600' },
    card: {
      backgroundColor: 'transparent',
      borderRadius: 20,
      paddingHorizontal: 18,
      paddingVertical: 12,
      marginBottom: 22,
      ...shadow,
    },
    overviewPlans: { borderRadius: 20, marginBottom: 24, ...shadow },
    overviewPreview: {
      minHeight: 80,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 12,
      paddingHorizontal: 18,
      paddingVertical: 16,
    },
    overviewPreviewIcon: {
      width: 39,
      height: 39,
      borderRadius: 13,
      alignItems: 'center',
      justifyContent: 'center',
      backgroundColor: C.pale,
    },
    overviewPreviewCopy: { flex: 1, minWidth: 0 },
    overviewPreviewTitle: { color: C.ink, fontSize: 13, fontWeight: '600', lineHeight: 19 },
    overviewPreviewSummary: { color: C.muted, fontSize: 11, lineHeight: 18, marginTop: 4 },
    overviewDivider: {
      marginLeft: 69,
      marginRight: 18,
      height: StyleSheet.hairlineWidth,
      backgroundColor: C.line,
    },
    onboardingCard: {
      backgroundColor: 'transparent',
      borderRadius: 20,
      padding: 21,
      marginBottom: 24,
    },
    recurringPreview: { flexDirection: 'row', alignItems: 'center', gap: 10, paddingVertical: 12 },
    recurringActiveToggle: {
      alignSelf: 'flex-start',
      paddingVertical: 11,
      paddingHorizontal: 14,
      borderRadius: 12,
      backgroundColor: C.pale,
      marginBottom: 18,
    },
    transactionRow: {
      minHeight: 80,
      flexDirection: 'row',
      alignItems: 'center',
      borderBottomColor: C.line,
      borderBottomWidth: StyleSheet.hairlineWidth,
      gap: 11,
      paddingVertical: 12,
    },
    txIcon: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      width: 40,
      height: 40,
      borderRadius: 14,
      backgroundColor: controlFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    txIconIncome: { backgroundColor: C.pale },
    rowTitle: { fontSize: 13, color: C.ink, fontWeight: '600', lineHeight: 19 },
    rowMeta: { fontSize: 11, color: C.muted, marginTop: 5, lineHeight: 17 },
    amount: {
      fontVariant: ['tabular-nums'],
      fontWeight: '600',
      fontSize: 12,
      textAlign: 'right',
      letterSpacing: -0.2,
    },
    positive: { color: C.green },
    negative: { color: C.red },
    txAmountWrap: { alignItems: 'flex-end', gap: 8, maxWidth: '46%' },
    rowBetween: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
    },
    progressTrack: {
      height: 6,
      backgroundColor: C.soft,
      borderRadius: 10,
      marginTop: 13,
      overflow: 'hidden',
    },
    progressFill: { height: '100%', borderRadius: 10, backgroundColor: C.green2 },
    progressDanger: { backgroundColor: C.red },
    progressWarning: { backgroundColor: C.amber },
    mutedSmall: { color: C.muted, fontSize: 11, lineHeight: 17, flexShrink: 1 },
    center: {
      flex: 1,
      backgroundColor: C.paper,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 30,
      gap: 18,
    },
    muted: { fontSize: 12, color: C.muted, lineHeight: 19 },
    mutedCenter: {
      color: C.muted,
      fontSize: 13,
      lineHeight: 22,
      textAlign: 'center',
      maxWidth: 310,
    },
    authWrap: { flex: 1 },
    authContent: {
      flexGrow: 1,
      alignItems: 'center',
      justifyContent: 'center',
      padding: 24,
      paddingTop: 30,
      paddingBottom: 34,
    },
    authBrand: {
      width: '100%',
      maxWidth: 450,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 9,
      marginBottom: 34,
    },
    brandMarkLarge: { width: 38, height: 38 },
    logoBig: {
      fontFamily: FONT_FAMILY.heading,
      fontSize: 24,
      fontWeight: '800',
      color: C.ink,
      letterSpacing: -1,
    },
    authIntro: { width: '100%', maxWidth: 450, marginBottom: 27 },
    authBadge: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 18 },
    authBadgeDot: { width: 5, height: 5, borderRadius: 3, backgroundColor: C.green },
    authBadgeText: { color: C.green, fontSize: 11, fontWeight: '600', letterSpacing: 1.4 },
    authHeadline: {
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 34,
      lineHeight: 44,
      fontWeight: '600',
      letterSpacing: -1.4,
    },
    authSub: {
      color: C.muted,
      fontSize: 13,
      lineHeight: 21,
      marginTop: 15,
      maxWidth: 330,
      marginBottom: 0,
    },
    authCard: {
      width: '100%',
      maxWidth: 450,
      backgroundColor: 'transparent',
      borderRadius: 24,
      padding: 23,
      ...shadow,
    },
    authCardHeading: { flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 9 },
    authCardHeadingCopy: { flex: 1 },
    authSecurityMark: {
      width: 38,
      height: 38,
      borderRadius: 13,
      backgroundColor: C.pale,
      alignItems: 'center',
      justifyContent: 'center',
    },
    authTitle: {
      fontFamily: FONT_FAMILY.heading,
      fontSize: 23,
      color: C.ink,
      fontWeight: '600',
      letterSpacing: -0.7,
      lineHeight: 29,
    },
    authCardSub: { fontSize: 12, lineHeight: 19, color: C.muted, marginBottom: 23 },
    authTrust: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 7,
      marginTop: 20,
      paddingHorizontal: 12,
    },
    secureNote: { color: C.muted, fontSize: 11, lineHeight: 17, textAlign: 'center' },
    field: { marginBottom: 19 },
    fieldLabel: {
      fontSize: 11,
      color: C.muted,
      fontWeight: '500',
      letterSpacing: 0.3,
      marginBottom: 9,
      lineHeight: 16,
    },
    input: {
      height: 51,
      borderRadius: 13,
      borderColor: C.line,
      borderWidth: 1,
      backgroundColor: dark ? '#17231c' : '#fafbfa',
      paddingHorizontal: 15,
      color: C.ink,
      fontSize: 14,
    },
    primaryButton: {
      minHeight: 51,
      alignItems: 'center',
      justifyContent: 'center',
      borderRadius: 14,
      backgroundColor: C.green,
      marginTop: 6,
      paddingHorizontal: 16,
      paddingVertical: 12,
    },
    buttonContent: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 7 },
    primaryText: { color: C.inverse, fontSize: 14, fontWeight: '600' },
    primaryCompact: {
      minHeight: 39,
      paddingHorizontal: 15,
      paddingVertical: 9,
      borderRadius: 11,
      marginTop: 0,
    },
    primaryCompactText: { fontSize: 11 },
    buttonDisabled: { opacity: 0.45 },
    linkButton: { paddingVertical: 16, alignItems: 'center' },
    switchMode: { alignItems: 'center', marginTop: 5, paddingVertical: 8 },
    passwordRow: {
      height: 51,
      borderRadius: 13,
      borderColor: C.line,
      borderWidth: 1,
      backgroundColor: dark ? '#17231c' : '#fafbfa',
      flexDirection: 'row',
      alignItems: 'center',
    },
    passwordInput: {
      flex: 1,
      height: '100%',
      minWidth: 0,
      paddingHorizontal: 15,
      color: C.ink,
      fontSize: 14,
    },
    passwordToggle: {
      height: '100%',
      paddingHorizontal: 15,
      alignItems: 'center',
      justifyContent: 'center',
    },
    notice: {
      flexDirection: 'row',
      padding: 14,
      backgroundColor: dangerSurface,
      borderRadius: 13,
      marginBottom: 17,
      alignItems: 'center',
    },
    noticeText: { flex: 1, color: C.red, fontSize: 12, lineHeight: 19 },
    noticeSuccess: { backgroundColor: C.pale },
    noticeSuccessText: { color: C.green },
    actionLine: {
      flexDirection: 'row',
      justifyContent: 'space-between',
      alignItems: 'center',
      gap: 12,
      marginBottom: 20,
    },
    filters: { flexDirection: 'row', gap: 8, marginBottom: 19 },
    filterPill: {
      paddingHorizontal: 17,
      paddingVertical: 11,
      backgroundColor: controlFill,
      borderColor: glassLine,
      borderWidth: 1,
      borderRadius: 12,
    },
    filterActive: { backgroundColor: selectedFill, borderColor: glassLine },
    filterText: { fontSize: 12, fontWeight: '500', color: C.muted },
    filterTextActive: { color: C.green, fontWeight: '600' },
    inlineActions: {
      flexDirection: 'row',
      flexWrap: 'wrap',
      gap: 6,
      alignItems: 'center',
      flexShrink: 1,
    },
    smallAction: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      minHeight: 30,
      paddingHorizontal: 9,
      paddingVertical: 7,
      backgroundColor: controlFill,
      borderRadius: 8,
      alignItems: 'center',
      justifyContent: 'center',
    },
    smallActionText: { color: C.green, fontSize: 11, fontWeight: '500' },
    dangerText: { color: C.red },
    monthChooser: {
      alignSelf: 'stretch',
      width: '100%',
      borderRadius: 28,
      padding: 5,
      marginBottom: 20,
    },
    monthChooserRow: { flexDirection: 'row', alignItems: 'center', width: '100%' },
    monthArrow: {
      width: 44,
      height: 44,
      borderRadius: 22,
      alignItems: 'center',
      justifyContent: 'center',
      flexShrink: 0,
    },
    monthText: {
      flex: 1,
      minWidth: 0,
      textAlign: 'center',
      color: C.ink,
      fontSize: 13,
      lineHeight: 20,
      fontWeight: '600',
      paddingHorizontal: 6,
    },
    monthLoading: {
      borderRadius: 20,
      padding: 22,
      gap: 12,
      alignItems: 'center',
      marginBottom: 22,
    },
    budgetSummaryCard: {
      backgroundColor: 'transparent',
      borderRadius: 22,
      paddingHorizontal: 21,
      paddingVertical: 22,
      marginBottom: 23,
      ...shadow,
    },
    budgetSummaryTop: { alignItems: 'center', flexDirection: 'column' },
    budgetRing: {
      width: 204,
      height: 204,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 13,
    },
    budgetRingTrack: {
      position: 'absolute',
      left: 10,
      top: 10,
      width: 184,
      height: 184,
      borderRadius: 100,
      borderColor: C.pale,
      borderWidth: 1,
    },
    budgetRingTick: { position: 'absolute', width: 5, height: 11, borderRadius: 4 },
    budgetRingCenter: { alignItems: 'center', justifyContent: 'center' },
    budgetRingPercent: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 38,
      fontWeight: '600',
      letterSpacing: -1.5,
    },
    budgetRingCaption: { color: C.muted, fontSize: 12, marginTop: 5 },
    budgetSummaryDetails: { alignItems: 'center', width: '100%', paddingHorizontal: 8 },
    budgetSummaryEyebrow: {
      color: C.muted,
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 1.1,
      marginTop: 2,
    },
    budgetSummarySpent: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 30,
      fontWeight: '600',
      letterSpacing: -1,
      marginTop: 11,
    },
    budgetSummaryOf: { color: C.muted, fontSize: 12, marginTop: 6 },
    budgetSummaryState: { color: C.green, fontSize: 12, fontWeight: '500', marginTop: 12 },
    budgetSummaryDivider: {
      height: StyleSheet.hairlineWidth,
      backgroundColor: C.line,
      marginTop: 23,
      marginBottom: 19,
    },
    budgetSummaryBottom: { flexDirection: 'row', gap: 12 },
    budgetSummaryMetric: {
      flex: 1,
      flexDirection: 'row',
      alignItems: 'center',
      gap: 10,
      paddingHorizontal: 5,
    },
    budgetMetricDot: { width: 7, height: 7, borderRadius: 4 },
    budgetMetricLabel: {
      color: C.muted,
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 0.8,
      marginBottom: 7,
    },
    budgetMetricValue: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 14,
      fontWeight: '600',
    },
    budgetCategoryCard: {
      backgroundColor: 'transparent',
      borderRadius: 19,
      paddingHorizontal: 17,
      paddingVertical: 18,
      marginBottom: 13,
    },
    budgetCategoryMain: {
      flex: 1,
      flexDirection: 'row',
      minWidth: 0,
      alignItems: 'center',
      gap: 11,
      marginRight: 2,
    },
    budgetCategoryIcon: {
      width: 39,
      height: 39,
      borderRadius: 13,
      justifyContent: 'center',
      alignItems: 'center',
    },
    budgetStatus: { fontSize: 11, color: C.green, marginTop: 10, lineHeight: 16 },
    budgetWarning: { color: C.amber },
    weekChooser: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      borderRadius: 15,
      paddingHorizontal: 12,
      paddingVertical: 9,
      backgroundColor: 'transparent',
      marginBottom: 20,
    },
    weekArrowButton: { width: 40, height: 40, justifyContent: 'center', alignItems: 'center' },
    weekLabel: { color: C.ink, fontSize: 12, fontWeight: '600' },
    metricGrid: { flexDirection: 'row', gap: 12, marginBottom: 2 },
    metricCard: {
      flex: 1,
      backgroundColor: 'transparent',
      borderRadius: 19,
      padding: 18,
      marginBottom: 12,
    },
    metricDot: {
      width: 7,
      height: 7,
      backgroundColor: C.green2,
      borderRadius: 4,
      marginBottom: 15,
    },
    metricDotRose: { backgroundColor: '#bc8a78' },
    metricLabel: {
      fontSize: 11,
      color: C.muted,
      fontWeight: '500',
      letterSpacing: 0.6,
      marginBottom: 8,
    },
    metricValue: {
      fontVariant: ['tabular-nums'],
      fontFamily: FONT_FAMILY.heading,
      fontSize: 19,
      color: C.ink,
      fontWeight: '600',
      letterSpacing: -0.5,
    },
    legend: { flexDirection: 'row', gap: 18, marginVertical: 17 },
    legendIncome: { fontSize: 11, color: C.green, fontWeight: '500' },
    legendExpense: { fontSize: 11, color: warmInk, fontWeight: '500' },
    chart: {
      height: 173,
      flexDirection: 'row',
      justifyContent: 'space-around',
      alignItems: 'flex-end',
      paddingTop: 14,
      marginBottom: 10,
    },
    chartColumn: { flex: 1, alignItems: 'center' },
    barPair: { height: 122, flexDirection: 'row', alignItems: 'flex-end', gap: 4 },
    bar: { width: 11, borderTopLeftRadius: 5, borderTopRightRadius: 5 },
    barIncome: { backgroundColor: C.green2 },
    barExpense: { backgroundColor: dark ? '#b29567' : '#d9c29a' },
    chartLabel: { color: C.muted, fontSize: 11, marginTop: 12 },
    rankRow: {
      minHeight: 75,
      flexDirection: 'row',
      gap: 12,
      alignItems: 'center',
      borderBottomColor: C.line,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: 10,
    },
    rankDot: {
      width: 37,
      height: 37,
      borderRadius: 12,
      backgroundColor: C.pale,
      justifyContent: 'center',
      alignItems: 'center',
    },
    empty: { alignItems: 'center', paddingVertical: 35, paddingHorizontal: 16 },
    emptyIcon: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      width: 48,
      height: 48,
      borderRadius: 17,
      backgroundColor: controlFill,
      alignItems: 'center',
      justifyContent: 'center',
      marginBottom: 16,
    },
    emptyTitle: { fontFamily: FONT_FAMILY.heading, color: C.ink, fontWeight: '600', fontSize: 14 },
    emptyBody: {
      color: C.muted,
      fontSize: 12,
      textAlign: 'center',
      marginTop: 8,
      lineHeight: 20,
      maxWidth: 260,
    },
    profileCard: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 15,
      borderRadius: 21,
      backgroundColor: 'transparent',
      padding: 20,
      marginBottom: 29,
    },
    profileAvatar: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      width: 51,
      height: 51,
      borderRadius: 17,
      backgroundColor: controlFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    profileAvatarText: { color: C.green, fontSize: 22, fontWeight: '600' },
    profileCardLabel: {
      fontSize: 11,
      fontWeight: '600',
      letterSpacing: 1.2,
      color: C.green,
      marginBottom: 7,
    },
    profileCardEmail: { fontSize: 14, fontWeight: '600', color: C.ink },
    moreSectionLabel: {
      color: C.muted,
      fontSize: 11,
      fontWeight: '500',
      letterSpacing: 1.3,
      marginBottom: 13,
      marginLeft: 3,
    },
    moreCard: {
      backgroundColor: 'transparent',
      borderRadius: 21,
      paddingHorizontal: 17,
      marginBottom: 19,
    },
    moreItem: {
      flexDirection: 'row',
      alignItems: 'center',
      gap: 13,
      minHeight: 86,
      borderBottomColor: C.line,
      borderBottomWidth: StyleSheet.hairlineWidth,
      paddingVertical: 15,
    },
    moreItemLast: { borderBottomWidth: 0 },
    moreIcon: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      width: 42,
      height: 42,
      borderRadius: 14,
      backgroundColor: controlFill,
      alignItems: 'center',
      justifyContent: 'center',
    },
    moreIconAlternate: { backgroundColor: warm },
    signOutButton: {
      flexDirection: 'row',
      alignItems: 'center',
      justifyContent: 'space-between',
      gap: 10,
      borderColor: glassLine,
      borderWidth: 1,
      backgroundColor: controlFill,
      borderRadius: 15,
      paddingVertical: 16,
      paddingHorizontal: 19,
      marginTop: 12,
      marginBottom: 12,
    },
    signOutText: { color: C.red, fontWeight: '500', fontSize: 12 },
    moreFooter: { alignItems: 'center', paddingTop: 24, paddingBottom: 10 },
    moreFooterBrand: {
      fontFamily: FONT_FAMILY.heading,
      color: C.muted,
      fontWeight: '600',
      fontSize: 15,
      letterSpacing: -0.5,
    },
    moreFooterCaption: { color: C.muted, fontSize: 11, marginTop: 7 },
    currencyChoices: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginBottom: 22 },
    currencyChoice: {
      paddingVertical: 11,
      paddingHorizontal: 15,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: glassLine,
      backgroundColor: controlFill,
    },
    currencySelected: { borderColor: glassLine, backgroundColor: selectedFill },
    currencyText: { color: C.muted, fontWeight: '500', fontSize: 12 },
    currencyTextSelected: { color: C.green },
    themeChoices: { flexDirection: 'row', gap: 11, marginTop: 20, marginBottom: 6 },
    themeChoice: {
      flex: 1,
      alignItems: 'center',
      paddingVertical: 16,
      borderWidth: 1,
      borderColor: glassLine,
      borderRadius: 14,
      backgroundColor: controlFill,
    },
    themeChoiceSelected: { borderColor: glassLine, backgroundColor: selectedFill },
    themeChoiceText: { color: C.muted, fontSize: 13, fontWeight: '500' },
    themeChoiceTextSelected: { color: C.green },
    accountCard: { marginTop: 2 },
    modalShade: { flex: 1, justifyContent: 'flex-end', alignItems: 'center' },
    modalBackdrop: {
      position: 'absolute',
      top: 0,
      right: 0,
      bottom: 0,
      left: 0,
      backgroundColor: 'rgba(10,25,17,0.4)',
    },
    modalFrame: { width: '100%', maxWidth: 640, maxHeight: '95%' },
    modalSheet: {
      flex: 1,
      borderRadius: 28,
      borderBottomLeftRadius: 0,
      borderBottomRightRadius: 0,
      paddingHorizontal: 25,
      paddingTop: 6,
      paddingBottom: 25,
    },
    modalDragArea: { height: 37, alignItems: 'center', justifyContent: 'center', marginBottom: 10 },
    modalHandle: {
      width: 35,
      height: 4,
      borderRadius: 4,
      backgroundColor: dark ? '#53675b' : '#d6dfd9',
    },
    modalScroll: { flex: 1 },
    modalTitle: {
      fontFamily: FONT_FAMILY.heading,
      color: C.ink,
      fontSize: 24,
      fontWeight: '600',
      marginBottom: 18,
      flex: 1,
      flexShrink: 1,
      letterSpacing: -0.8,
    },
    modalCloseButton: {
      width: 44,
      height: 44,
      alignItems: 'center',
      justifyContent: 'center',
      alignSelf: 'flex-start',
    },
    segment: {
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: glassLine,
      flexDirection: 'row',
      backgroundColor: controlFill,
      borderRadius: 13,
      padding: 4,
      marginBottom: 22,
    },
    segmentButton: { flex: 1, paddingVertical: 12, alignItems: 'center', borderRadius: 10 },
    segmentActive: { backgroundColor: selectedFill, ...shadow },
    segmentText: { color: C.muted, fontSize: 12, fontWeight: '500' },
    segmentTextActive: { color: C.green, fontWeight: '600' },
    choiceWrap: { flexDirection: 'row', flexWrap: 'wrap', gap: 8 },
    choiceChip: {
      paddingHorizontal: 14,
      paddingVertical: 12,
      borderRadius: 12,
      borderWidth: 1,
      borderColor: glassLine,
      backgroundColor: controlFill,
    },
    choiceSelected: { backgroundColor: selectedFill, borderColor: glassLine },
    choiceText: { color: C.muted, fontSize: 11, fontWeight: '500' },
    choiceTextSelected: { color: C.green },
  }
  if (Platform.OS === 'android') {
    const overrides = {
      // The Android navigation stays fixed above the content too, so preserve
      // enough scroll room for the last control to clear the bar.
      pageContent: { paddingHorizontal: 20, paddingBottom: 132 },
      ambientBackdrop: { display: 'none' },
      topbar: { paddingHorizontal: 20, paddingTop: 8, paddingBottom: 16 },
      pageHeading: { marginBottom: 24 },
      toolbarCircle: { width: 48, height: 48, borderRadius: 24 },
      walletCard: { borderRadius: 28 },
      card: { borderRadius: 20, shadowOpacity: 0, elevation: 0 },
      walletStat: { borderRadius: 20, shadowOpacity: 0, elevation: 0 },
      input: {
        height: 56,
        borderRadius: 4,
        borderColor: material.outline,
        backgroundColor: material.surfaceLow,
        fontSize: 16,
      },
      passwordRow: {
        height: 56,
        borderRadius: 4,
        borderColor: material.outline,
        backgroundColor: material.surfaceLow,
      },
      primaryButton: { minHeight: 48, borderRadius: 24 },
      primaryCompact: { minHeight: 48, borderRadius: 24 },
      primaryCompactText: { fontSize: 13 },
      primaryText: { fontSize: 14 },
      smallAction: { minHeight: 48, borderRadius: 24, borderWidth: 0, paddingHorizontal: 16 },
      filterPill: { minHeight: 48, borderRadius: 8 },
      choiceChip: { minHeight: 48, borderRadius: 8 },
      choiceText: { fontSize: 13 },
      currencyChoice: { minHeight: 48, borderRadius: 8 },
      currencyText: { fontSize: 13 },
      modalSheet: { borderWidth: 0 },
      modalHandle: { width: 32, backgroundColor: material.outline },
      segment: {
        borderRadius: 28,
        padding: 0,
        borderColor: material.outline,
        backgroundColor: 'transparent',
      },
      segmentButton: { minHeight: 48, borderRadius: 28, justifyContent: 'center' },
      segmentActive: { shadowOpacity: 0, elevation: 0 },
      segmentText: { fontSize: 14 },
    }
    for (const [key, value] of Object.entries(overrides)) base[key] = { ...base[key], ...value }
  }
  return StyleSheet.create(base)
}

const STYLE_THEMES = { light: createStyles('light'), dark: createStyles('dark') }
const styles = new Proxy({}, { get: (_target, key) => STYLE_THEMES[activeTheme][key] })
