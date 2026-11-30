// Cache in-flight verification so React StrictMode cannot consume a one-time link twice.
const verifications = new WeakMap()

export function confirmEmailLink(client, href) {
  const url = new URL(href)
  const hash = new URLSearchParams(url.hash.slice(1))
  const param = (name) => url.searchParams.get(name) || hash.get(name)
  if (param('error') || param('error_code') || param('error_description')) {
    return Promise.reject(new Error('This confirmation link has expired or is no longer valid.'))
  }

  const tokenHash = param('token_hash')
  if (!tokenHash) {
    // Supabase initializes implicit-token and PKCE callbacks automatically.
    return client.auth.getSession().then(({ data, error }) => {
      if (error) throw error
      return data.session
    })
  }

  const type = param('type') || 'email'
  if (!['email', 'signup'].includes(type)) {
    return Promise.reject(new Error('This link is not an email confirmation link.'))
  }
  const previous = verifications.get(client)
  if (previous?.href === href) return previous.promise
  const promise = client.auth.verifyOtp({ token_hash: tokenHash, type }).then(({ data, error }) => {
    if (error) throw error
    return data.session
  })
  verifications.set(client, { href, promise })
  return promise
}
