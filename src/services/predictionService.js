import { requireSupabase } from '../lib/supabaseClient.js'
import { getBudgetForecastForClient } from '../../shared/predictiveBudgeting.js'

export async function getBudgetForecast(userId, month, { signal } = {}) {
  return getBudgetForecastForClient({
    client: requireSupabase(),
    userId,
    month,
    apiUrl: import.meta.env.VITE_PREDICTION_API_URL?.trim() || '',
    signal,
  })
}
