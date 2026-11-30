import { localDate } from '../../shared/expenseCapture.js'

export async function readCaptureFile(file) {
  if (!file || file.size > 8 * 1024 * 1024) throw new Error('Choose a document smaller than 8 MB.')
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onerror = () => reject(new Error('Could not read that document.'))
    reader.onload = () => resolve(String(reader.result).split(',')[1])
    reader.readAsDataURL(file)
  })
}

export function reminderDue(preferences, userId, now = new Date()) {
  if (!preferences.reminderEnabled || !/^\d{2}:\d{2}$/.test(preferences.reminderTime || ''))
    return false
  const [hour, minute] = preferences.reminderTime.split(':').map(Number)
  if (now.getHours() * 60 + now.getMinutes() < hour * 60 + minute) return false
  try {
    const state = JSON.parse(localStorage.getItem(`spendwise.capture.reminder.${userId}`) || '{}')
    return state.dismissed !== localDate(now) && Number(state.snoozedUntil || 0) <= now.getTime()
  } catch {
    return true
  }
}

export function postponeReminder(userId, minutes = 0) {
  const now = new Date()
  try {
    localStorage.setItem(
      `spendwise.capture.reminder.${userId}`,
      JSON.stringify(
        minutes
          ? { snoozedUntil: now.getTime() + minutes * 60_000 }
          : { dismissed: localDate(now) },
      ),
    )
  } catch {
    /* Reminder remains usable without local storage. */
  }
}
