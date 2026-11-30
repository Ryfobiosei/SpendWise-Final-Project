import { Platform } from 'react-native'
import * as Notifications from 'expo-notifications'

const KIND = 'expense-catchup'
const CATEGORY = 'expensecapture'
let activeUserId = null
let generation = 0
let initialized = false

function initialize() {
  if (initialized || Platform.OS === 'web') return
  initialized = true
  Notifications.setNotificationHandler({
    handleNotification: async (notification) => {
      const allowed = notification.request.content.data?.userId === activeUserId
      return {
        shouldShowBanner: allowed,
        shouldShowList: allowed,
        shouldPlaySound: false,
        shouldSetBadge: false,
      }
    },
  })
}

async function cancelScheduled() {
  const scheduled = await Notifications.getAllScheduledNotificationsAsync()
  await Promise.all(
    scheduled
      .filter((item) => item.content.data?.kind === KIND)
      .map((item) => Notifications.cancelScheduledNotificationAsync(item.identifier)),
  )
}

export async function requestCaptureNotificationPermission() {
  if (Platform.OS === 'web')
    throw new Error('Daily device reminders are available in the iOS and Android app.')
  initialize()
  if (Platform.OS === 'android') {
    await Notifications.setNotificationChannelAsync(KIND, {
      name: 'Daily check-in',
      importance: Notifications.AndroidImportance.DEFAULT,
    })
  }
  let permission = await Notifications.getPermissionsAsync()
  if (!permission.granted) permission = await Notifications.requestPermissionsAsync()
  if (!permission.granted)
    throw new Error(
      'Notifications are disabled. Allow SpendWise notifications in your device settings to enable a reminder.',
    )
}

export async function configureCaptureReminder(userId, preferences) {
  const current = ++generation
  activeUserId = userId || null
  if (Platform.OS === 'web') return
  initialize()
  await cancelScheduled()
  if (current !== generation || !userId || !preferences?.reminderEnabled) return
  if (!(await Notifications.getPermissionsAsync()).granted || current !== generation) return
  const match = /^(\d{2}):(\d{2})$/.exec(preferences.reminderTime || '')
  if (!match || Number(match[1]) > 23 || Number(match[2]) > 59)
    throw new Error('Choose a reminder time in HH:MM format.')
  await Notifications.setNotificationCategoryAsync(CATEGORY, [
    { identifier: 'review', buttonTitle: 'Review today', options: { opensAppToForeground: true } },
    { identifier: 'snooze', buttonTitle: 'In one hour', options: { opensAppToForeground: true } },
    { identifier: 'dismiss', buttonTitle: 'Dismiss', options: { opensAppToForeground: false } },
  ])
  if (current !== generation) return
  const identifier = await Notifications.scheduleNotificationAsync({
    content: {
      title: 'A moment for your day',
      body: 'Anything you would like to add to SpendWise?',
      categoryIdentifier: CATEGORY,
      data: { kind: KIND, userId },
      sound: false,
    },
    trigger: {
      type: Notifications.SchedulableTriggerInputTypes.DAILY,
      hour: Number(match[1]),
      minute: Number(match[2]),
      channelId: KIND,
    },
  })
  if (current !== generation || userId !== activeUserId)
    await Notifications.cancelScheduledNotificationAsync(identifier)
}

export async function clearCaptureReminders() {
  generation += 1
  activeUserId = null
  if (Platform.OS !== 'web') await cancelScheduled()
}

export function subscribeCaptureReminder(userId, onOpen) {
  if (Platform.OS === 'web') return () => {}
  initialize()
  const handle = async (response) => {
    const data = response?.notification?.request?.content?.data
    if (data?.kind !== KIND || data.userId !== userId || userId !== activeUserId) return
    if (response.actionIdentifier === 'snooze') {
      const identifier = await Notifications.scheduleNotificationAsync({
        content: {
          title: 'Your daily check-in',
          body: 'Ready for a moment in SpendWise?',
          categoryIdentifier: CATEGORY,
          data: { kind: KIND, userId },
          sound: false,
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.TIME_INTERVAL,
          seconds: 3600,
          channelId: KIND,
        },
      })
      if (userId !== activeUserId) await Notifications.cancelScheduledNotificationAsync(identifier)
    } else if (response.actionIdentifier !== 'dismiss') onOpen()
    await Notifications.clearLastNotificationResponseAsync()
  }
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    handle(response).catch(() => {})
  })
  Notifications.getLastNotificationResponseAsync()
    .then((response) => {
      if (response) return handle(response)
    })
    .catch(() => {})
  return () => subscription.remove()
}
