export function authErrorMessage(error) {
  const code = String(error?.code || '').toLowerCase()
  const message = String(error?.message || '')
  if (/email address not authorized/i.test(message))
    return 'We could not send your email. Please try again later. If it continues, contact support.'
  if (
    /email rate limit|over_email_send_rate_limit|too many requests|after \d+ seconds/i.test(
      `${code} ${message}`,
    )
  )
    return 'Too many email requests. Please wait a few minutes before trying again.'
  if (/user_already_exists|user already registered|already registered/i.test(`${code} ${message}`))
    return 'An account may already use this email. Try signing in or use Forgot password.'
  if (/weak_password|password should be at least|password is too short/i.test(`${code} ${message}`))
    return 'Choose a stronger password with at least 8 characters.'
  if (/invalid email|email_address_invalid/i.test(`${code} ${message}`))
    return 'Enter a valid email address and try again.'
  if (/email not confirmed/i.test(message))
    return 'Please confirm your email before signing in. Check your inbox and spam folder for the confirmation link.'
  if (/invalid login credentials/i.test(message))
    return 'That email and password do not match. Check them and try again.'
  return message || 'Something went wrong. Please try again.'
}

export function isRecentlyCreated(user) {
  const createdAt = Date.parse(user?.created_at || '')
  const age = Date.now() - createdAt
  return Number.isFinite(createdAt) && age >= -60 * 1000 && age < 15 * 60 * 1000
}
