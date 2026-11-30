export const RECOVERY_STORAGE_KEY = 'spendwise.password-recovery'
const RECOVERY_WINDOW_MS = 30 * 60 * 1000

export function passwordChecks(password, confirmation) {
  return {
    length: password.length >= 8,
    matches: confirmation.length > 0 && password === confirmation,
  }
}

export function recoveryMarker(userId, now = Date.now()) {
  return { userId, expiresAt: now + RECOVERY_WINDOW_MS }
}

export function hasRecoverySession(marker, userId, now = Date.now()) {
  return (
    !!userId &&
    marker?.userId === userId &&
    Number.isFinite(marker.expiresAt) &&
    marker.expiresAt > now
  )
}
