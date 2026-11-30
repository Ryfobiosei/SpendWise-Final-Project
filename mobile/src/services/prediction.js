import { supabase } from '../lib/supabase'
import { getBudgetForecastForClient, localDate } from '../../../shared/predictiveBudgeting.js'

export function getBudgetForecast(userId, month = localDate().slice(0, 7), options = {}) {
  return getBudgetForecastForClient({
    client: supabase,
    userId,
    month,
    apiUrl: process.env.EXPO_PUBLIC_PREDICTION_API_URL || '',
    signal: options.signal,
    asOf: options.asOf || localDate(),
  })
}
