export function readableAuthError(error, fallback = 'Something went wrong. Please try again.') {
  const message = error?.message || ''

  if (/email address not authorized/i.test(message)) {
    return 'We could not send your email. Please try again later. If it continues, contact support.'
  }
  if (/email rate limit|over_email_send_rate_limit|too many requests/i.test(message)) {
    return 'Too many email requests. Please wait a few minutes before trying again.'
  }
  if (/invalid login credentials/i.test(message)) {
    return 'That email and password do not match. Check them and try again.'
  }
  if (/email not confirmed/i.test(message)) {
    return 'Please confirm your email before signing in. If the link did not arrive, request another confirmation email below.'
  }

  return message || fallback
}
