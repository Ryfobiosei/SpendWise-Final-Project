import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL?.trim() ?? ''
const supabasePublishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY?.trim() ?? ''

let validUrl = false
if (supabaseUrl) {
  try {
    const parsedUrl = new URL(supabaseUrl)
    validUrl = parsedUrl.protocol === 'https:' || parsedUrl.protocol === 'http:'
  } catch {
    validUrl = false
  }
}

export const supabaseConfigError = !supabaseUrl
  ? 'The account service is temporarily unavailable. Please try again later.'
  : !supabasePublishableKey
    ? 'The account service is temporarily unavailable. Please try again later.'
    : !validUrl
      ? 'The account service is temporarily unavailable. Please try again later.'
      : null

export const isSupabaseConfigured = supabaseConfigError === null

export const supabase = isSupabaseConfigured
  ? createClient(supabaseUrl, supabasePublishableKey)
  : null

export function requireSupabase() {
  if (!supabase) {
    throw new Error(supabaseConfigError ?? 'The account service is temporarily unavailable.')
  }

  return supabase
}
