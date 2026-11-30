import React, { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import Pressable from '../../platform/PlatformPressable'
import { Text } from '../../components/ui/Typography'
import GlassSurface from '../../components/ui/GlassSurface'
import { supabase } from '../../lib/supabase'
import { localDate } from '../../../../shared/expenseCapture'
import { analyzeSpendingPatterns } from '../../../../shared/spendingPatterns'

const PAGE_SIZE = 1000
const MAX_HISTORY = 10_000

function dateBefore(days) {
  const value = new Date(`${localDate()}T12:00:00Z`)
  value.setUTCDate(value.getUTCDate() - days)
  return value.toISOString().slice(0, 10)
}
function format(value, currency) {
  return new Intl.NumberFormat('en', { style: 'currency', currency }).format(Number(value) || 0)
}
function failure(error, fallback) {
  if (['42P01', 'PGRST200', 'PGRST202', 'PGRST204', 'PGRST205'].includes(error?.code))
    return 'Spending insights are temporarily unavailable. Please try again later.'
  return error?.message || fallback
}
function Action({ children, colors, primary, disabled, onPress }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.action,
        {
          borderColor: primary ? colors.green : colors.line,
          backgroundColor: primary ? colors.green : colors.paper,
          opacity: disabled ? 0.5 : 1,
        },
      ]}
    >
      <Text
        style={{ color: primary ? colors.inverse : colors.green, fontSize: 11, fontWeight: '600' }}
      >
        {children}
      </Text>
    </Pressable>
  )
}

export default function SpendingCoach({
  userId,
  currency = 'GHS',
  categories = [],
  goals = [],
  colors,
  refreshVersion = 0,
  onCatchUp,
}) {
  const [result, setResult] = useState(null)
  const [transactions, setTransactions] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [saving, setSaving] = useState('')
  const [expanded, setExpanded] = useState('')
  const [retry, setRetry] = useState(0)
  const historyById = useMemo(
    () => new Map(transactions.map((item) => [item.id, item])),
    [transactions],
  )

  useEffect(() => {
    let active = true
    async function load() {
      setLoading(true)
      setError('')
      try {
        const { data: auth, error: authError } = await supabase.auth.getUser()
        if (authError || auth?.user?.id !== userId)
          throw new Error('Your account changed or your session expired. Sign in again.')
        const history = []
        let historyCount = 0
        while (history.length < MAX_HISTORY) {
          const {
            data: page,
            error: pageError,
            count,
          } = await supabase
            .from('transactions')
            .select(
              'id,category_id,type,amount,description,transaction_date,category:categories!transactions_category_matches_owner_and_type(id,name,type)',
              { count: 'exact' },
            )
            .eq('user_id', userId)
            .eq('type', 'expense')
            .gte('transaction_date', dateBefore(180))
            .order('transaction_date', { ascending: true })
            .order('id', { ascending: true })
            .range(history.length, history.length + PAGE_SIZE - 1)
          if (pageError)
            throw new Error(
              failure(pageError, 'Could not load recorded expenses for pattern analysis.'),
            )
          history.push(...(page || []))
          historyCount = Number(count || 0)
          if (history.length >= historyCount) break
          if (!(page || []).length)
            throw new Error('Could not load a complete spending history for pattern analysis.')
        }
        if (historyCount > MAX_HISTORY)
          throw new Error('Pattern analysis is limited to 10,000 expenses from the past 180 days.')
        const [budgetResult, feedbackResult] = await Promise.all([
          supabase
            .from('budgets')
            .select('id,category_id,amount,budget_month')
            .eq('user_id', userId)
            .eq('budget_month', `${localDate().slice(0, 7)}-01`),
          supabase
            .from('financial_insight_feedback')
            .select('insight_key,feedback_kind,verdict')
            .eq('user_id', userId),
        ])
        if (budgetResult.error)
          throw new Error(
            failure(budgetResult.error, 'Could not load budget details for coaching.'),
          )
        if (feedbackResult.error)
          throw new Error(
            failure(feedbackResult.error, 'Could not load your coaching preferences.'),
          )
        const feedback = (feedbackResult.data || []).map((item) =>
          item.feedback_kind === 'pattern'
            ? { pattern_id: item.insight_key, response: item.verdict }
            : { action_kind: item.insight_key, response: item.verdict },
        )
        const analysis = analyzeSpendingPatterns({
          transactions: history,
          categories,
          budgets: budgetResult.data || [],
          goals,
          feedback,
          referenceDate: localDate(),
        })
        if (active) {
          setTransactions(history)
          setResult(analysis)
        }
      } catch (loadError) {
        if (active) setError(loadError?.message || 'Could not load spending patterns.')
      } finally {
        if (active) setLoading(false)
      }
    }
    load()
    return () => {
      active = false
    }
  }, [userId, refreshVersion, retry, categories, goals])

  async function rate(item, kind, verdict) {
    const insightKey = kind === 'pattern' ? item.id : item.kind
    setSaving(`${kind}:${insightKey}`)
    setError('')
    try {
      const { error: saveError } = await supabase
        .from('financial_insight_feedback')
        .upsert(
          { user_id: userId, insight_key: insightKey, feedback_kind: kind, verdict },
          { onConflict: 'user_id,insight_key' },
        )
      if (saveError) throw new Error(failure(saveError, 'Could not save your feedback.'))
      setRetry((value) => value + 1)
    } catch (saveError) {
      setError(saveError?.message || 'Could not save your feedback.')
    } finally {
      setSaving('')
    }
  }

  return (
    <GlassSurface
      variant="card"
      colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
      style={styles.card}
    >
      <Text style={[styles.eyebrow, { color: colors.green }]}>PERSONALISED REVIEW</Text>
      <Text style={[styles.title, { color: colors.ink }]}>Spending patterns & coaching</Text>
      <Text style={[styles.copy, { color: colors.muted }]}>
        These are prompts based on your recorded entries, not fraud claims or proof that spending
        was unwanted.
      </Text>
      {loading && (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.green} />
          <Text style={{ color: colors.muted }}>Checking recorded patterns…</Text>
        </View>
      )}
      {!loading && !!error && (
        <View>
          <Text accessibilityRole="alert" style={[styles.copy, { color: colors.red }]}>
            {error}
          </Text>
          <Action colors={colors} onPress={() => setRetry((value) => value + 1)}>
            Try again
          </Action>
        </View>
      )}
      {!loading && !error && result && (
        <>
          <Text style={[styles.status, { color: colors.muted }]}>
            {result.historyCount
              ? `${result.historyCount} expenses from the past 180 days · local, explainable checks`
              : 'Add a few expenses to start building a review.'}
          </Text>
          <Text style={[styles.section, { color: colors.ink }]}>Review flags</Text>
          {result.patterns.length ? (
            result.patterns.map((pattern) => (
              <View key={pattern.id} style={[styles.item, { borderColor: colors.line }]}>
                <Text style={[styles.itemTitle, { color: colors.ink }]}>{pattern.title}</Text>
                <Text style={[styles.copy, { color: colors.muted }]}>{pattern.description}</Text>
                {typeof pattern.amount === 'number' && (
                  <Text style={[styles.amount, { color: colors.ink }]}>
                    {format(pattern.amount, currency)}
                  </Text>
                )}
                <View style={styles.actions}>
                  <Action
                    colors={colors}
                    onPress={() => setExpanded((value) => (value === pattern.id ? '' : pattern.id))}
                  >
                    {expanded === pattern.id
                      ? 'Hide entries'
                      : `Show ${pattern.transactionIds.length} entries`}
                  </Action>
                  <Action
                    colors={colors}
                    disabled={saving === `pattern:${pattern.id}`}
                    onPress={() => rate(pattern, 'pattern', 'expected')}
                  >
                    {saving === `pattern:${pattern.id}` ? 'Saving…' : 'Expected'}
                  </Action>
                </View>
                {expanded === pattern.id &&
                  pattern.transactionIds.map((id) => {
                    const row = historyById.get(id)
                    return row ? (
                      <Text key={id} style={[styles.evidence, { color: colors.muted }]}>
                        {row.transaction_date} ·{' '}
                        {row.description || row.category?.name || 'Expense'} ·{' '}
                        {format(row.amount, currency)}
                      </Text>
                    ) : null
                  })}
              </View>
            ))
          ) : (
            <Text style={[styles.copy, { color: colors.muted }]}>
              No review flags yet. Recent entries may fit earlier patterns, or more history is
              needed.
            </Text>
          )}
          <Text style={[styles.section, { color: colors.ink }]}>One small next step</Text>
          {result.coaching.map((coach) => (
            <View key={coach.id} style={[styles.item, { borderColor: colors.line }]}>
              <Text style={[styles.itemTitle, { color: colors.ink }]}>{coach.title}</Text>
              <Text style={[styles.copy, { color: colors.muted }]}>{coach.description}</Text>
              <Text style={[styles.reason, { color: colors.muted }]}>{coach.reason}</Text>
              <View style={styles.actions}>
                <Action
                  colors={colors}
                  primary
                  disabled={saving === `coaching:${coach.kind}`}
                  onPress={() => rate(coach, 'coaching', 'helpful')}
                >
                  {saving === `coaching:${coach.kind}` ? 'Saving…' : 'Helpful'}
                </Action>
                <Action
                  colors={colors}
                  disabled={saving === `coaching:${coach.kind}`}
                  onPress={() => rate(coach, 'coaching', 'not_useful')}
                >
                  Not useful
                </Action>
              </View>
              {coach.method === 'feedback-ranked' && (
                <Text style={[styles.reason, { color: colors.green }]}>
                  Ordered using your earlier usefulness ratings.
                </Text>
              )}
            </View>
          ))}
          <Action colors={colors} onPress={onCatchUp}>
            Catch up on entries
          </Action>
          <Text style={[styles.footnote, { color: colors.muted }]}>
            Expected flags disappear from this review. Ratings change only the future order of
            suggestion types; they do not claim a financial outcome.
          </Text>
        </>
      )}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  card: { borderWidth: 1, borderRadius: 20, padding: 18, marginTop: 4, marginBottom: 22 },
  eyebrow: { fontSize: 10, fontWeight: '700', letterSpacing: 1, marginBottom: 7 },
  title: { fontSize: 19, fontWeight: '700', marginBottom: 8 },
  copy: { fontSize: 12, lineHeight: 19, marginBottom: 8 },
  loading: { flexDirection: 'row', gap: 10, alignItems: 'center', paddingVertical: 10 },
  status: { fontSize: 11, lineHeight: 17, marginBottom: 16 },
  section: { fontSize: 15, fontWeight: '700', marginTop: 8, marginBottom: 10 },
  item: { borderWidth: 1, borderRadius: 13, padding: 12, marginBottom: 10 },
  itemTitle: { fontSize: 14, fontWeight: '700', marginBottom: 6 },
  amount: { fontSize: 16, fontWeight: '700', marginBottom: 9 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 7, marginTop: 2 },
  action: {
    minHeight: 34,
    borderWidth: 1,
    borderRadius: 9,
    paddingHorizontal: 10,
    paddingVertical: 8,
    alignItems: 'center',
    justifyContent: 'center',
  },
  evidence: { fontSize: 11, lineHeight: 17, paddingTop: 7 },
  reason: { fontSize: 11, lineHeight: 17, marginBottom: 9 },
  footnote: { fontSize: 10, lineHeight: 16, marginTop: 14 },
})
