const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
  'Cache-Control': 'no-store',
}

function reply(status, body) {
  return new Response(JSON.stringify(body), { status, headers })
}

function readKey(env, names, mapName) {
  // Prefer modern keys; fall back to legacy keys for older projects.
  if (env(names[0])) return env(names[0])
  try {
    const keys = JSON.parse(env(mapName) || '{}')
    const key = keys.default || Object.values(keys)[0]
    if (typeof key === 'string' && key) return key
  } catch {
    /* Fall back to the legacy environment variable. */
  }
  return env(names[1])
}

// Dependencies are injected so auth failures can be tested without live accounts.
export function createResetHandler({ createClient, env }) {
  return async (request) => {
    if (request.method === 'OPTIONS') return new Response('ok', { headers })
    if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })
    const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(\S+)$/i)?.[1]
    if (!accessToken) return reply(401, { error: 'Sign in again before resetting your data.' })

    let body
    try {
      body = await request.json()
    } catch {
      return reply(400, { error: 'Enter your current password and confirm the reset.' })
    }
    if (
      body?.confirmation !== 'RESET_MY_DATA' ||
      typeof body?.password !== 'string' ||
      !body.password ||
      body.password.length > 1024
    ) {
      return reply(400, { error: 'Enter your current password and confirm the reset.' })
    }

    const url = env('SUPABASE_URL')
    const publicKey = readKey(
      env,
      ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
      'SUPABASE_PUBLISHABLE_KEYS',
    )
    const secretKey = readKey(
      env,
      ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
      'SUPABASE_SECRET_KEYS',
    )
    if (!url || !publicKey || !secretKey)
      return reply(503, { error: 'Data reset is not available yet. Please try again later.' })

    try {
      // Never use a caller-supplied email or user ID. Auth verifies the access token.
      const authClient = createClient(url, publicKey, {
        auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      })
      const { data: identity, error: identityError } = await authClient.auth.getUser(accessToken)
      if (identityError || !identity?.user?.id || !identity.user.email) {
        return reply(401, { error: 'Sign in again before resetting your data.' })
      }

      // This client is request-local. It cannot replace the browser/mobile session.
      const { data: verified, error: passwordError } = await authClient.auth.signInWithPassword({
        email: identity.user.email,
        password: body.password,
      })
      body.password = ''
      if (passwordError?.status === 429 || passwordError?.code === 'over_request_rate_limit') {
        return reply(429, { error: 'Too many attempts. Wait a few minutes before trying again.' })
      }
      if (passwordError || !verified?.session || verified?.user?.id !== identity.user.id) {
        return reply(403, {
          error: 'Could not verify your current password. Check it and try again.',
        })
      }

      // Keep administrative access separate from the reauthenticated user client.
      try {
        const admin = createClient(url, secretKey, {
          auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
        })
        const { error } = await admin.rpc('reset_spendwise_data', { p_user_id: identity.user.id })
        if (error)
          return reply(500, { error: 'The reset could not be completed. Please try again later.' })
        return reply(200, { ok: true })
      } finally {
        // Revoke only the temporary verification session, never the user's app session.
        try {
          await authClient.auth.signOut({ scope: 'local' })
        } catch {
          /* Best-effort cleanup. */
        }
      }
    } catch {
      // Never return or log credentials, tokens, or provider error payloads.
      return reply(503, {
        error:
          'Could not complete the reset request. Check your connection and refresh your data before trying again.',
      })
    }
  }
}
