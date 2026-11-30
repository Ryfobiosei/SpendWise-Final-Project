import { useEffect, useMemo, useState } from 'react'
import { AuthContext } from './authContextValue.js'
import {
  isSupabaseConfigured,
  requireSupabase,
  supabaseConfigError,
} from '../lib/supabaseClient.js'
import {
  hasRecoverySession,
  recoveryMarker,
  RECOVERY_STORAGE_KEY,
} from '../../shared/passwordRecovery.js'

export function AuthProvider({ children }) {
  const [session, setSession] = useState(null)
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(isSupabaseConfigured)
  const [recovery, setRecovery] = useState(() => {
    try {
      return JSON.parse(sessionStorage.getItem(RECOVERY_STORAGE_KEY))
    } catch {
      return null
    }
  })

  useEffect(() => {
    if (!isSupabaseConfigured) return undefined

    const client = requireSupabase()
    const {
      data: { subscription },
    } = client.auth.onAuthStateChange((event, nextSession) => {
      if (event === 'PASSWORD_RECOVERY') {
        const marker = recoveryMarker(nextSession?.user?.id)
        setRecovery(marker)
        try {
          sessionStorage.setItem(RECOVERY_STORAGE_KEY, JSON.stringify(marker))
        } catch {
          /* The in-memory flow still works. */
        }
      } else if (event === 'SIGNED_OUT') {
        setRecovery(null)
        try {
          sessionStorage.removeItem(RECOVERY_STORAGE_KEY)
        } catch {
          /* Optional browser storage. */
        }
      }
      setSession(nextSession)
      setUser(nextSession?.user ?? null)
      setLoading(false)
    })

    return () => subscription.unsubscribe()
  }, [])

  const value = useMemo(
    () => ({
      user,
      session,
      loading,
      passwordRecovery: hasRecoverySession(recovery, user?.id),
      isConfigured: isSupabaseConfigured,
      configurationError: supabaseConfigError,
      signUp: async ({ email, password, fullName }) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.signUp({
          email,
          password,
          options: {
            data: { full_name: fullName },
            emailRedirectTo: `${window.location.origin}/auth/callback`,
          },
        })

        if (error) throw error
        return data
      },
      resendSignupConfirmation: async (email) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.resend({
          type: 'signup',
          email,
          options: { emailRedirectTo: `${window.location.origin}/auth/callback` },
        })

        if (error) throw error
        return data
      },
      signIn: async ({ email, password }) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.signInWithPassword({ email, password })

        if (error) throw error
        return data
      },
      signOut: async () => {
        const client = requireSupabase()
        const { error } = await client.auth.signOut({ scope: 'local' })

        if (error) throw error
      },
      resetPassword: async (email) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.resetPasswordForEmail(email, {
          // Keep the already-authorized redirect URL for deployed Supabase projects.
          // Login renders the dedicated recovery interface for this legacy address.
          redirectTo: `${window.location.origin}/login?password-reset=1`,
        })

        if (error) throw error
        return data
      },
      updatePassword: async (password) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.updateUser({ password })

        if (error) throw error
        setRecovery(null)
        try {
          sessionStorage.removeItem(RECOVERY_STORAGE_KEY)
        } catch {
          /* Optional browser storage. */
        }
        return data
      },
      updateEmail: async (email) => {
        const client = requireSupabase()
        const { data, error } = await client.auth.updateUser(
          { email },
          {
            emailRedirectTo: `${window.location.origin}/dashboard/settings?email-updated=1`,
          },
        )

        if (error) throw error
        return data
      },
    }),
    [user, session, loading, recovery],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
