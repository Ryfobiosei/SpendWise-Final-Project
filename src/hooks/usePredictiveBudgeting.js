import { useEffect, useState } from 'react'
import { getBudgetForecast } from '../services/predictionService.js'

export function usePredictiveBudgeting(userId, month, refreshVersion = 0) {
  const [retryVersion, setRetryVersion] = useState(0)
  const [result, setResult] = useState({ key: null, forecast: null, error: '', loading: false })
  const key = JSON.stringify([userId, month, refreshVersion, retryVersion])

  useEffect(() => {
    if (!userId) return undefined
    const controller = new AbortController()
    let active = true
    getBudgetForecast(userId, month, { signal: controller.signal })
      .then((forecast) => {
        if (active) setResult({ key, forecast, error: '', loading: false })
      })
      .catch((error) => {
        if (active && error?.name !== 'AbortError') {
          setResult({
            key,
            forecast: null,
            error: error?.message || 'Your spending outlook could not be loaded.',
            loading: false,
          })
        }
      })

    return () => {
      active = false
      controller.abort()
    }
  }, [userId, month, refreshVersion, retryVersion, key])

  // Hide results immediately when the account, month, or underlying records change.
  const current =
    result.key === key ? result : { forecast: null, error: '', loading: Boolean(userId) }

  return {
    forecast: current.forecast,
    loading: current.loading,
    error: current.error,
    retry: () => setRetryVersion((version) => version + 1),
  }
}
