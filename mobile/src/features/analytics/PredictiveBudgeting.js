import React, { useEffect, useMemo, useState } from 'react'
import { ActivityIndicator, StyleSheet, View } from 'react-native'
import Pressable from '../../platform/PlatformPressable'
import { Text } from '../../components/ui/Typography'
import { FONT_FAMILY } from '../../lib/fonts'
import Icon from '../../components/ui/icons/Icon'
import GlassSurface from '../../components/ui/GlassSurface'
import { getBudgetForecast } from '../../services/prediction'

const DEFAULT_COLORS = {
  ink: '#182622',
  muted: '#78847f',
  green: '#176b50',
  pale: '#e9f3ed',
  white: '#ffffff',
  paper: '#f6f7f9',
  line: '#e8ecea',
  red: '#c45953',
  amber: '#a97624',
}
const riskOrder = { 'over-budget': 0, 'at-risk': 1, learning: 2, 'within-budget': 3 }
const money = (value, currency) => {
  try {
    return new Intl.NumberFormat('en', {
      style: 'currency',
      currency,
      maximumFractionDigits: 2,
    }).format(value)
  } catch {
    return `${currency} ${Number(value).toFixed(2)}`
  }
}
const methodLabel = (method) =>
  ({
    'gradient-boosting': 'Learned spending forecast',
    'recent-average': 'Recent-average estimate',
    'budget-only': 'Learning period',
  })[method] || 'Spending estimate'

function Action({ title, onPress, colors }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.action,
        { borderColor: colors.line, opacity: pressed ? 0.65 : 1 },
      ]}
    >
      <Text style={[styles.actionText, { color: colors.green }]}>{title}</Text>
    </Pressable>
  )
}

function CategoryOutlook({ item, currency, compact, colors }) {
  const limitReached = item.spent >= item.limit
  const color =
    item.spent > item.limit
      ? colors.red
      : limitReached || item.risk === 'at-risk'
        ? colors.amber
        : item.risk === 'learning'
          ? colors.muted
          : colors.green
  const hasForecast = Number.isFinite(item.forecast)
  const remaining = Math.max(0, item.remaining)
  const warning = limitReached
    ? item.spent > item.limit
      ? `${money(item.spent - item.limit, currency)} already over budget`
      : 'Budget limit already reached'
    : item.risk === 'at-risk' && hasForecast
      ? `May finish ${money(Math.max(0, item.forecast - item.limit), currency)} over budget`
      : item.risk === 'learning'
        ? 'More recorded history is needed for a forecast'
        : 'Estimated spending is within your budget'
  return (
    <View style={[styles.category, { borderColor: colors.line }]}>
      <View style={styles.topline}>
        <Text style={[styles.categoryName, { color: colors.ink }]}>{item.categoryName}</Text>
        <Text style={[styles.method, { color: colors.muted }]}>{methodLabel(item.method)}</Text>
      </View>
      <Text accessibilityLiveRegion="polite" style={[styles.warning, { color }]}>
        {warning}
      </Text>
      <View style={styles.metrics}>
        <View style={[styles.metric, { backgroundColor: colors.paper || colors.pale }]}>
          <Text style={[styles.label, { color: colors.muted }]}>ACTUAL RECORDED</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={[styles.value, { color: colors.ink }]}
          >
            {money(item.spent, currency)}
          </Text>
        </View>
        <View style={[styles.metric, { backgroundColor: colors.paper || colors.pale }]}>
          <Text style={[styles.label, { color: colors.muted }]}>EXPECTED MONTH-END</Text>
          <Text
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.75}
            style={[styles.value, { color: colors.ink }]}
          >
            {hasForecast ? money(item.forecast, currency) : 'Still learning'}
          </Text>
        </View>
      </View>
      {hasForecast && Number.isFinite(item.lower) && Number.isFinite(item.upper) && !compact ? (
        <Text style={[styles.detail, { color: colors.muted }]}>
          Estimated range: {money(item.lower, currency)}–{money(item.upper, currency)}
        </Text>
      ) : null}
      <Text style={[styles.detail, { color: colors.muted }]}>
        {money(remaining, currency)} remaining from your {money(item.limit, currency)} budget
      </Text>
      {Number.isFinite(item.weeklyTarget) && item.daysRemaining > 0 ? (
        <View style={[styles.allocation, { backgroundColor: colors.pale }]}>
          <Text style={[styles.allocationText, { color: colors.green }]}>
            {money(item.weeklyTarget, currency)} budget allocation for the next{' '}
            {Math.min(7, item.daysRemaining)} days
          </Text>
          {!compact ? (
            <Text style={[styles.detail, { color: colors.muted }]}>
              Your remaining budget spread across the {item.daysRemaining} days left. Upcoming bills
              still need to fit within it.
            </Text>
          ) : null}
        </View>
      ) : null}
      {!hasForecast && !compact ? (
        <Text style={[styles.detail, { color: colors.muted }]}>
          Keep recording expenses consistently. Your budget and actual spending remain available
          while the forecast learns.
        </Text>
      ) : null}
    </View>
  )
}

export default function PredictiveBudgeting({
  userId,
  month,
  currency = 'GHS',
  compact = false,
  embedded = false,
  refreshKey,
  colors = DEFAULT_COLORS,
  colorScheme = 'light',
  onOpenBudgets,
}) {
  const [attempt, setAttempt] = useState(0)
  const [state, setState] = useState({ key: null, data: null, error: '' })
  const requestKey = useMemo(
    () => ({ userId, month, refreshKey, attempt }),
    [userId, month, refreshKey, attempt],
  )
  useEffect(() => {
    if (!requestKey.userId || !requestKey.month) return undefined
    let active = true
    const controller = new AbortController()
    getBudgetForecast(requestKey.userId, requestKey.month, { signal: controller.signal })
      .then((data) => {
        if (active) setState({ key: requestKey, data, error: '' })
      })
      .catch(() => {
        if (active)
          setState({
            key: requestKey,
            data: null,
            error:
              'Your budget outlook could not be loaded. Your recorded budgets are still available.',
          })
      })
    return () => {
      active = false
      controller.abort()
    }
  }, [requestKey])

  if (!userId || !month) return null
  const data = state.key === requestKey ? state.data : null
  const error = state.key === requestKey ? state.error : ''
  const retry = () => setAttempt((value) => value + 1)
  const categories = [...(data?.categories || [])].sort(
    (a, b) => (riskOrder[a.risk] ?? 4) - (riskOrder[b.risk] ?? 4),
  )
  const warnings = categories.filter(
    (item) => item.spent >= item.limit || item.risk === 'at-risk',
  ).length

  if (compact) {
    const needsAttention = data?.status === 'ready' && warnings > 0
    const summary = error
      ? 'Outlook unavailable · view your budgets'
      : !data
        ? 'Checking your spending…'
        : data.status === 'historical'
          ? 'View this month’s recorded spending'
          : data.status !== 'ready'
            ? 'Forecasts begin when the month starts'
            : !categories.length
              ? 'Add a budget to see your outlook'
              : needsAttention
                ? `${warnings} ${warnings === 1 ? 'category needs' : 'categories need'} attention`
                : data.reason === 'service-unavailable'
                  ? 'Personalized forecasts temporarily unavailable'
                  : categories.some(
                        (item) => item.risk === 'learning' || !Number.isFinite(item.forecast),
                      )
                    ? 'Still learning your spending patterns'
                    : 'Estimated spending is within your budgets'
    const preview = (
      <Pressable
        accessibilityRole={onOpenBudgets ? 'button' : undefined}
        accessibilityLabel={`Budget outlook. ${summary}`}
        accessibilityHint={
          onOpenBudgets ? 'Opens your budgets and full spending outlook.' : undefined
        }
        onPress={onOpenBudgets}
        disabled={!onOpenBudgets}
        style={({ pressed }) => [styles.previewRow, { opacity: pressed ? 0.65 : 1 }]}
      >
        <View style={[styles.headingIcon, { backgroundColor: colors.pale }]}>
          <Icon name="chart" size={21} color={colors.green} />
        </View>
        <View style={styles.previewCopy}>
          <Text style={[styles.previewTitle, { color: colors.ink }]}>Budget outlook</Text>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.previewSummary, { color: needsAttention ? colors.amber : colors.muted }]}
          >
            {summary}
          </Text>
        </View>
        {onOpenBudgets ? <Icon name="chevron-right" size={18} color={colors.muted} /> : null}
      </Pressable>
    )
    return embedded ? (
      preview
    ) : (
      <GlassSurface variant="card" colorScheme={colorScheme} style={styles.previewCard}>
        {preview}
      </GlassSurface>
    )
  }

  return (
    <GlassSurface variant="card" colorScheme={colorScheme} style={styles.card}>
      <View style={styles.heading}>
        <View style={[styles.headingIcon, { backgroundColor: colors.pale }]}>
          <Icon name="chart" size={21} color={colors.green} />
        </View>
        <View style={styles.headingCopy}>
          <Text style={[styles.eyebrow, { color: colors.green }]}>A LOOK AHEAD</Text>
          <Text style={[styles.title, { color: colors.ink }]}>Budget outlook</Text>
        </View>
      </View>
      {!data && !error ? (
        <View style={styles.loading}>
          <ActivityIndicator color={colors.green} />
          <Text style={[styles.detail, { color: colors.muted }]}>
            Checking your recorded spending…
          </Text>
        </View>
      ) : error ? (
        <View>
          <Text accessibilityLiveRegion="polite" style={[styles.detail, { color: colors.muted }]}>
            {error}
          </Text>
          <Action title="Try again" onPress={retry} colors={colors} />
        </View>
      ) : data.status !== 'ready' ? (
        <Text style={[styles.detail, { color: colors.muted }]}>
          {data.status === 'historical'
            ? 'This month has ended. Review actual spending below; forward-looking estimates are available for the current month.'
            : 'This month has not started. Forecasts become available when this month begins.'}
        </Text>
      ) : !categories.length ? (
        <Text style={[styles.detail, { color: colors.muted }]}>
          Create a monthly category budget to see spending estimates and early warnings here.
        </Text>
      ) : (
        <>
          <Text
            accessibilityLiveRegion="polite"
            style={[styles.summary, { color: warnings ? colors.amber : colors.muted }]}
          >
            {warnings
              ? `${warnings} ${warnings === 1 ? 'category needs' : 'categories need'} attention before your next purchase.`
              : 'Compare recorded spending with your expected month-end totals.'}
          </Text>
          {data.reason === 'service-unavailable' ? (
            <View style={styles.fallback}>
              <Text style={[styles.detail, { color: colors.muted }]}>
                Personalized forecasts are temporarily unavailable. Recent-average estimates are
                shown where possible.
              </Text>
              <Action title="Retry forecast" onPress={retry} colors={colors} />
            </View>
          ) : null}
          {categories.map((item) => (
            <CategoryOutlook
              key={item.budgetId || item.categoryId}
              item={item}
              currency={currency}
              compact={false}
              colors={colors}
            />
          ))}
          <Text style={[styles.footnote, { color: colors.muted }]}>
            Based on expenses recorded through {data.asOf}. Estimates can change. Budget allocations
            are a planning guide; they do not show available cash or a bank balance.
          </Text>
        </>
      )}
    </GlassSurface>
  )
}

const styles = StyleSheet.create({
  card: { borderRadius: 20, padding: 19, marginBottom: 24 },
  previewCard: { borderRadius: 20, marginBottom: 24 },
  previewRow: {
    minHeight: 80,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    paddingHorizontal: 18,
    paddingVertical: 16,
  },
  previewCopy: { flex: 1, minWidth: 0 },
  previewTitle: {
    fontFamily: FONT_FAMILY.heading,
    fontSize: 13,
    fontWeight: '600',
    lineHeight: 19,
  },
  previewSummary: { fontSize: 11, lineHeight: 17, marginTop: 5 },
  heading: {
    flexDirection: 'row',
    alignItems: 'center',
    flexWrap: 'wrap',
    gap: 11,
    marginBottom: 13,
  },
  headingIcon: {
    width: 39,
    height: 39,
    borderRadius: 13,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headingCopy: { flex: 1, minWidth: 110 },
  eyebrow: { fontSize: 11, letterSpacing: 1.2, fontWeight: '500', marginBottom: 5 },
  title: { fontFamily: FONT_FAMILY.heading, fontSize: 18, fontWeight: '600', letterSpacing: -0.5 },
  loading: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 13 },
  summary: { fontSize: 12, lineHeight: 19, marginBottom: 7 },
  category: { paddingVertical: 18, borderTopWidth: StyleSheet.hairlineWidth, marginTop: 8 },
  topline: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', gap: 7 },
  categoryName: { fontSize: 14, fontWeight: '600', flexGrow: 1 },
  method: { fontSize: 11, lineHeight: 16 },
  warning: { fontSize: 12, lineHeight: 19, marginTop: 9, fontWeight: '500' },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginTop: 16, marginBottom: 6 },
  metric: { flex: 1, minWidth: 110, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 14 },
  label: { fontSize: 11, fontWeight: '500', letterSpacing: 0.6, marginBottom: 8, lineHeight: 16 },
  value: {
    fontFamily: FONT_FAMILY.heading,
    fontVariant: ['tabular-nums'],
    fontSize: 18,
    fontWeight: '600',
    letterSpacing: -0.5,
  },
  detail: { fontSize: 11, lineHeight: 18, marginTop: 7, flexShrink: 1 },
  allocation: { borderRadius: 13, padding: 13, marginTop: 13 },
  allocationText: { fontSize: 12, fontWeight: '500', lineHeight: 19 },
  footnote: { fontSize: 11, lineHeight: 17, marginTop: 10 },
  fallback: { marginTop: 6, marginBottom: 7 },
  action: {
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 11,
    paddingVertical: 10,
    alignSelf: 'flex-start',
  },
  actionText: { fontSize: 11, fontWeight: '500' },
})
