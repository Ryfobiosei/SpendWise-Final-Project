import StatementImportSuccess from '../../components/ui/StatementImportSuccess'
import React, { useEffect, useRef, useState } from 'react'
import { ActivityIndicator, Platform, Pressable, Switch, View } from 'react-native'
import * as DocumentPicker from 'expo-document-picker'
import { File } from 'expo-file-system'
import { Text, TextInput } from '../../components/ui/Typography'
import Skeleton from '../../components/ui/Skeleton'
import { FONT_FAMILY } from '../../lib/fonts'
import { supabase } from '../../lib/supabase'
import { createWallet } from '../../../../shared/moneyService'
import { isLocalDocumentExtraction } from '../../../../shared/documentExtraction'
import { loadStatementImportKeys, monthlyStatementPlan } from '../../../../shared/statementMonthly'
import {
  applyStatementCategory,
  statementCategoryGroups,
  statementCategoryBatches,
  applyStatementBatches,
  hasSimilarStatementRow,
  extractStatement,
  loadStatementData,
  prepareStatement,
  statementPreviewTotals,
  statementImportInsights,
  statementReviewRows,
  saveStatement,
  statementSummary,
  validateStatementRows,
} from '../../../../shared/statementImport'
export default function StatementImports({ userId, colors, onSaved }) {
  const [data, setData] = useState(null)
  const [loadAttempt, setLoadAttempt] = useState(0)
  const [account, setAccount] = useState('')
  const [view, setView] = useState('')
  const [month, setMonth] = useState('')
  const [name, setName] = useState('')
  const [kind, setKind] = useState('momo')
  const [rows, setRows] = useState([])
  const [priorKeys, setPriorKeys] = useState(new Set())
  const [imports, setImports] = useState([])
  const [overview, setOverview] = useState(null)
  const [confirming, setConfirming] = useState(false)
  const [acceptDifference, setAcceptDifference] = useState(false)
  useEffect(() => {
    setConfirming(false)
    setAcceptDifference(false)
  }, [rows, account, data])
  const [categoryGroup, setCategoryGroup] = useState('')
  const [batchChoices, setBatchChoices] = useState({})
  const [batchUndo, setBatchUndo] = useState(null)
  const [reviewFilter, setReviewFilter] = useState('all')
  const [reviewPage, setReviewPage] = useState(0)
  const [bulkCategory, setBulkCategory] = useState('')
  const [onlyUncategorized, setOnlyUncategorized] = useState(true)
  const [consent, setConsent] = useState(false)
  const [busy, setBusy] = useState(false)
  const [readingStage, setReadingStage] = useState('')
  const [message, setMessage] = useState('')
  const [success, setSuccess] = useState(null)
  const [warnings, setWarnings] = useState([])
  const lock = useRef(false)
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    setMessage('')
    loadStatementData(supabase, userId)
      .then((value) => {
        if (live.current) setData(value)
      })
      .catch((error) => {
        if (live.current) setMessage(error.message)
      })
    return () => {
      live.current = false
    }
  }, [userId, loadAttempt])
  async function run(action) {
    if (lock.current) return
    lock.current = true
    setBusy(true)
    setMessage('')
    try {
      await action()
    } catch (error) {
      if (live.current) setMessage(error.message)
    } finally {
      lock.current = false
      if (live.current) {
        setBusy(false)
        setReadingStage('')
      }
    }
  }
  const input = (label, value, onChange) => (
    <View
      style={{
        gap: 5,
      }}
    >
      <Text
        style={{
          color: colors.muted,
        }}
      >
        {label}
      </Text>
      <TextInput
        accessibilityLabel={label}
        value={value || ''}
        editable={!busy}
        onChangeText={onChange}
        style={{
          borderWidth: 1,
          borderColor: colors.line,
          borderRadius: 8,
          padding: 12,
          color: colors.ink,
        }}
      />
    </View>
  )
  function patch(index, values) {
    setRows((current) =>
      current.map((row, i) =>
        i === index
          ? {
              ...row,
              ...values,
            }
          : row,
      ),
    )
  }
  async function choose() {
    await run(async () => {
      setSuccess(null)
      if (!account || !consent)
        throw new Error('Choose the statement account and allow processing first.')
      const picked = await DocumentPicker.getDocumentAsync({
        type: ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'],
        copyToCacheDirectory: true,
        multiple: false,
      })
      if (picked.canceled || !live.current) return
      const file = picked.assets[0]
      if (file.size > 8 * 1024 * 1024) throw new Error('Choose a statement smaller than 8 MB.')
      setReadingStage('Reading your statement. Keep SpendWise open while the entries are checked.')
      const base64 =
        Platform.OS === 'web'
          ? await new Promise((resolve, reject) => {
              const reader = new FileReader()
              reader.onload = () => resolve(String(reader.result).split(',')[1])
              reader.onerror = reject
              if (file.file) reader.readAsDataURL(file.file)
              else
                fetch(file.uri)
                  .then((response) => response.blob())
                  .then((blob) => reader.readAsDataURL(blob))
                  .catch(reject)
            })
          : await new File(file.uri).base64()
      const statement = await extractStatement(supabase, {
        base64,
        mimeType: file.mimeType || (/\.pdf$/i.test(file.name) ? 'application/pdf' : 'image/jpeg'),
        currency: data.currency,
      })
      if (!live.current) return
      setReadingStage('Checking previously imported entries…')
      const previous = await loadStatementImportKeys(supabase, userId, account)
      if (!live.current) return
      setPriorKeys(new Set(previous.map((row) => row.import_key)))
      setImports(previous)
      setOverview(statement.overview || null)
      setReviewPage(0)
      setCategoryGroup('')
      setReviewFilter('all')
      setBulkCategory('')
      setBatchChoices({})
      setBatchUndo(null)
      setRows(prepareStatement(statement, data))
      setWarnings(statement.warnings || [])
      setMessage(
        `Read ${statement.transactions.length} transactions. Review uncertain entries before importing.`,
      )
    })
  }
  const card = {
    padding: 18,
    borderWidth: 1,
    borderColor: colors.line,
    borderRadius: 16,
    gap: 12,
  }
  if (!data && !message) return <Skeleton label="Loading statement accounts…" colors={colors} />
  if (!data)
    return (
      <View style={card}>
        <Text
          style={{
            color: colors.ink,
          }}
        >
          {message}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => setLoadAttempt((attempt) => attempt + 1)}
          style={{ minHeight: 48, justifyContent: 'center' }}
        >
          <Text style={{ color: colors.green, fontWeight: '600' }}>Retry loading accounts</Text>
        </Pressable>
      </View>
    )
  const summary = statementSummary(
    data.history.filter((row) => !month || row.transaction_date.startsWith(month)),
    view,
  )
  const problem = validateStatementRows(rows, data.categories)
  const totals = statementPreviewTotals(rows)
  const insights = statementImportInsights(rows, data.categories, priorKeys)
  const plan = monthlyStatementPlan({
    rows,
    wallet: data.wallets.find((wallet) => wallet.id === account),
    history: data.history,
    movements: data.movements,
    imports,
    overview,
  })
  const money = (value) => (value === null ? 'Unavailable' : `${data.currency} ${value.toFixed(2)}`)
  const importBlocked = !!problem || !plan.newRows || plan.conflicts > 0 || plan.similar > 0
  const entries = rows.map((row, index) => ({ row, index }))
  const groups = statementCategoryGroups(entries, data.categories, data.history, priorKeys)
  const batches = statementCategoryBatches(entries, data.categories, priorKeys)
  const batchResult = applyStatementBatches(rows, data.categories, batches, batchChoices, priorKeys)
  const activeGroup = groups.find((group) => group.key === categoryGroup)
  const groupIndices = new Set(activeGroup?.indices)
  const visibleEntries = statementReviewRows(rows, { filter: reviewFilter, priorKeys }).filter(
    ({ index }) => !categoryGroup || groupIndices.has(index),
  )
  const page = Math.min(reviewPage, Math.max(0, Math.ceil(visibleEntries.length / 20) - 1))
  const pageEntries = visibleEntries.slice(page * 20, (page + 1) * 20)
  const bulkResult =
    activeGroup && bulkCategory
      ? applyStatementCategory(rows, data.categories, bulkCategory, activeGroup.indices, {
          onlyUncategorized,
        })
      : null
  return (
    <View
      style={{
        gap: 16,
      }}
    >
      {success && (
        <StatementImportSuccess
          result={success}
          colors={colors}
          onDismiss={() => setSuccess(null)}
        />
      )}
      {!!message && (
        <Text
          accessibilityRole="alert"
          style={{
            color: colors.ink,
          }}
        >
          {message}
        </Text>
      )}
      <View style={card}>
        <Text
          style={{
            color: colors.ink,
            fontSize: 18,
            fontFamily: FONT_FAMILY.heading,
          }}
        >
          Your sources
        </Text>
        {
          <StatementAction
            title={'All sources'}
            onPress={() => setView('')}
            selected={view === ''}
            disabled={busy || false}
            colors={colors}
            key={'All sources'}
          />
        }
        {data.wallets.map((wallet) => (
          <StatementAction
            title={wallet.name}
            onPress={() => setView(wallet.id)}
            selected={view === wallet.id}
            disabled={busy || false}
            colors={colors}
            key={wallet.id}
          />
        ))}
        {input('Month (YYYY-MM; empty for all time)', month, setMonth)}
        <Text
          style={{
            color: colors.ink,
          }}
        >
          Income: {data.currency} {summary.income.toFixed(2)}
          {'\n'}Spending: {data.currency} {summary.expenses.toFixed(2)}
          {'\n'}Recorded net: {data.currency} {summary.net.toFixed(2)}
        </Text>
        <Text
          style={{
            color: colors.muted,
          }}
        >
          Recorded activity, not a verified account balance. Transfers are excluded.
        </Text>
      </View>
      <View style={card}>
        <Text
          style={{
            color: colors.ink,
            fontSize: 18,
            fontFamily: FONT_FAMILY.heading,
          }}
        >
          Statement account
        </Text>
        {data.wallets.map((wallet) => (
          <StatementAction
            title={`Import to ${wallet.name}`}
            onPress={() => setAccount(wallet.id)}
            selected={account === wallet.id}
            disabled={busy || rows.length > 0}
            colors={colors}
            key={wallet.id}
          />
        ))}
        {input('New account name (e.g. MTN MoMo or GCB salary)', name, setName)}
        <View
          style={{
            flexDirection: 'row',
            gap: 8,
          }}
        >
          {
            <StatementAction
              title={'MoMo'}
              onPress={() => setKind('momo')}
              selected={kind === 'momo'}
              disabled={busy || false}
              colors={colors}
              key={'MoMo'}
            />
          }
          {
            <StatementAction
              title={'Bank'}
              onPress={() => setKind('bank')}
              selected={kind === 'bank'}
              disabled={busy || false}
              colors={colors}
              key={'Bank'}
            />
          }
        </View>
        {
          <StatementAction
            title={'Add account'}
            onPress={() =>
              run(async () => {
                const wallet = await createWallet(supabase, userId, {
                  name,
                  kind,
                })
                const fresh = await loadStatementData(supabase, userId)
                if (live.current) {
                  setData(fresh)
                  setAccount(wallet.id)
                  setName('')
                }
              })
            }
            selected={false}
            disabled={busy || rows.length > 0 || !name.trim()}
            colors={colors}
            key={'Add account'}
          />
        }
        <Text
          style={{
            color: colors.muted,
          }}
        >
          {isLocalDocumentExtraction()
            ? 'Read this statement locally on the connected Mac. Review the extracted entries before importing.'
            : 'Allow SpendWise to send this statement to its document processing service.'}{' '}
          SpendWise keeps imported details, not the original file.
        </Text>
        {!!readingStage && (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
            <ActivityIndicator color={colors.green || colors.ink} />
            <Text accessibilityLiveRegion="polite" style={{ color: colors.ink, flex: 1 }}>
              {readingStage}
            </Text>
          </View>
        )}
        <Switch
          accessibilityLabel="Allow statement processing"
          value={consent}
          disabled={busy}
          onValueChange={setConsent}
        />
        {
          <StatementAction
            title={'Choose statement PDF or image'}
            onPress={choose}
            selected={false}
            disabled={busy || !account || !consent || rows.length > 0}
            colors={colors}
            key={'Choose statement PDF or image'}
          />
        }
        <Text
          style={{
            color: colors.muted,
          }}
        >
          Include all pages. Maximum 8 MB and 500 transactions. Same-currency statements only.
        </Text>
      </View>
      {rows.length > 0 && (
        <View style={card}>
          <Text
            style={{
              color: colors.ink,
              fontSize: 18,
              fontFamily: FONT_FAMILY.heading,
            }}
          >
            Review transactions
          </Text>
          <Text
            style={{
              color: colors.muted,
            }}
          >
            Unknown entries start excluded. Check the purpose and direction of every transfer.
            References prevent duplicate imports; without references, check overlapping statements
            carefully. Budgets remain your chosen limits.
          </Text>
          <View style={{ ...card, backgroundColor: colors.surface }}>
            <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading, fontSize: 20 }}>
              Your statement snapshot
            </Text>
            <Text style={{ color: colors.muted }}>
              {insights.selected} new selected entries. Previously imported entries are excluded.
              This is activity, not a verified account balance.
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 12 }}>
              {[
                ['Money received', money(insights.received), 'Includes transfers in'],
                ['Money sent', money(insights.sent), 'Includes transfers out and fees'],
                ['Listed fees & taxes', money(insights.fees), 'Already included in money sent'],
                [
                  'Largest outgoing entry',
                  insights.largest ? money(insights.largest.amount) : '—',
                  insights.largest
                    ? `${insights.largest.description} · ${insights.largest.date}`
                    : 'No new outgoing entry selected',
                ],
              ].map(([label, value, detail]) => (
                <View key={label} style={{ ...card, flexGrow: 1, flexBasis: 140, padding: 14 }}>
                  <Text style={{ color: colors.muted }}>{label}</Text>
                  <Text
                    style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading, fontSize: 22 }}
                  >
                    {value}
                  </Text>
                  <Text style={{ color: colors.muted, fontSize: 12 }}>{detail}</Text>
                </View>
              ))}
            </View>
            {!insights.complete && (
              <Text style={{ color: colors.muted }}>
                Check invalid amounts and unclassified selected entries to calculate this snapshot.
              </Text>
            )}
          </View>
          <View style={card}>
            <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading }}>
              A few checks before you import
            </Text>
            <Text style={{ color: colors.muted }}>
              Pick a step to focus your review. An entry may appear in more than one step.
            </Text>
            {[
              ['unreviewed', insights.needsReview, 'Need review'],
              ['uncategorized', insights.uncategorized, 'Need a category'],
              ['unknown', insights.unknown, 'Unclassified'],
              ['duplicates', insights.duplicates, 'Duplicates skipped'],
            ].map(([filter, count, label]) => (
              <StatementAction
                key={filter}
                title={`${count} · ${label}`}
                selected={reviewFilter === filter}
                disabled={busy || count === 0}
                colors={colors}
                onPress={() => {
                  setReviewFilter(filter)
                  setCategoryGroup('')
                  setReviewPage(0)
                }}
              />
            ))}
            <StatementAction
              title="Show all entries"
              disabled={busy}
              colors={colors}
              onPress={() => {
                setReviewFilter('all')
                setCategoryGroup('')
                setReviewPage(0)
              }}
            />
          </View>
          <Text style={{ color: colors.ink }}>
            Income: {money(totals.income)}
            {'\n'}Expenses: {money(totals.expense)}
            {'\n'}
            Transfer in: {money(totals.transfer_in)}
            {'\n'}Transfer out: {money(totals.transfer_out)}
          </Text>
          <Text style={{ color: colors.muted }}>
            {plan.newRows} new entries · {plan.duplicates} already imported · {plan.conflicts}{' '}
            reference conflicts
          </Text>
          {warnings.map((warning, index) => (
            <Text
              key={index}
              style={{
                color: colors.muted,
              }}
            >
              {warning}
            </Text>
          ))}
          <View style={card}>
            <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading, fontSize: 20 }}>
              Categorize in batches
            </Text>
            <Text style={{ color: colors.muted }}>
              Choose once for a whole batch, then apply together. Existing categories stay
              unchanged. Similar wording can cover different purposes; review exceptions before
              importing.
            </Text>
            {['expense', 'income']
              .filter((type) => batches.some((b) => b.type === type))
              .map((type) => (
                <View key={type} style={{ gap: 8 }}>
                  <Text style={{ color: colors.ink }}>
                    Default for remaining {type === 'expense' ? 'expenses' : 'income'}
                  </Text>
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {[
                      { id: '', name: 'Choose per batch' },
                      ...data.categories.filter((c) => c.type === type),
                    ].map((c) => (
                      <StatementAction
                        key={c.id}
                        title={c.name}
                        colors={colors}
                        disabled={busy}
                        selected={(batchChoices[`type:${type}`] || '') === c.id}
                        onPress={() =>
                          setBatchChoices((current) => ({ ...current, [`type:${type}`]: c.id }))
                        }
                      />
                    ))}
                  </View>
                </View>
              ))}
            {batches.map((batch) => (
              <View key={batch.key} style={card}>
                <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading }}>
                  {batch.label}
                </Text>
                <Text style={{ color: colors.muted }}>
                  {batch.indices.length} entries · {batch.type} · {money(batch.total)}
                </Text>
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                  {[
                    { id: '', name: 'Use default' },
                    ...data.categories.filter((c) => c.type === batch.type),
                  ].map((c) => (
                    <StatementAction
                      key={c.id}
                      title={c.name}
                      colors={colors}
                      disabled={busy}
                      selected={(batchChoices[batch.key] || '') === c.id}
                      onPress={() =>
                        setBatchChoices((current) => ({ ...current, [batch.key]: c.id }))
                      }
                    />
                  ))}
                </View>
              </View>
            ))}
            {!batches.length && (
              <Text style={{ color: colors.muted }}>
                All selected new income and expense entries have a category.
              </Text>
            )}
            {!!batches.length && (
              <StatementAction
                title={`Apply categories to ${batchResult.changed} entries`}
                colors={colors}
                disabled={busy || !batchResult.changed}
                onPress={() => {
                  setBatchUndo({ before: rows, after: batchResult.rows })
                  setRows(batchResult.rows)
                  setBatchChoices({})
                  setMessage(
                    `Categories assigned to ${batchResult.changed} entries in one step. Review before importing.`,
                  )
                }}
              />
            )}
            {batchUndo && (
              <StatementAction
                title="Undo batch categories"
                colors={colors}
                disabled={busy || rows !== batchUndo.after}
                onPress={() => {
                  setRows(batchUndo.before)
                  setBatchUndo(null)
                  setMessage('Batch category choices undone.')
                }}
              />
            )}
          </View>
          {(groups.length > 0 || categoryGroup) && (
            <View style={card}>
              <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading }}>
                Assign categories by description
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                <StatementAction
                  title="All entries"
                  selected={!categoryGroup}
                  disabled={busy}
                  colors={colors}
                  onPress={() => {
                    setReviewPage(0)
                    setCategoryGroup('')
                    setBulkCategory('')
                  }}
                />
                {groups.map((group) => (
                  <StatementAction
                    key={group.key}
                    title={`${group.label} · ${group.type} · ${group.indices.length}`}
                    selected={group.key === activeGroup?.key}
                    disabled={busy}
                    colors={colors}
                    onPress={() => {
                      setReviewPage(0)
                      setCategoryGroup(group.key)
                      setReviewFilter('all')
                      setBulkCategory(group.suggestedCategoryId)
                    }}
                  />
                ))}
              </View>
              {activeGroup && (
                <>
                  {!!activeGroup.suggestedCategoryId && (
                    <Text style={{ color: colors.muted }}>
                      Suggested from saved entries with this description.
                    </Text>
                  )}
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                    {data.categories
                      .filter((item) => item.type === activeGroup.type)
                      .map((item) => (
                        <StatementAction
                          key={item.id}
                          title={item.name}
                          selected={bulkCategory === item.id}
                          disabled={busy}
                          colors={colors}
                          onPress={() => setBulkCategory(item.id)}
                        />
                      ))}
                  </View>
                  <Text style={{ color: colors.ink }}>Only uncategorized entries</Text>
                  <Switch
                    accessibilityLabel="Only uncategorized entries"
                    value={onlyUncategorized}
                    disabled={busy}
                    onValueChange={setOnlyUncategorized}
                  />
                  <StatementAction
                    title={`Apply to ${bulkResult?.changed || 0} entries`}
                    disabled={busy || !bulkResult?.changed}
                    colors={colors}
                    onPress={() => {
                      setRows(bulkResult.rows)
                      setMessage(
                        `Category assigned to ${bulkResult.changed} entries. Check the changes before importing.`,
                      )
                    }}
                  />
                </>
              )}
            </View>
          )}
          <StatementAction
            title="Review all selected new entries"
            disabled={
              busy ||
              !rows.some(
                (row) =>
                  row.include &&
                  !row.reviewed &&
                  row.type !== 'unknown' &&
                  !priorKeys.has(row.importKey),
              )
            }
            colors={colors}
            onPress={() =>
              setRows((current) =>
                current.map((row) =>
                  row.include && row.type !== 'unknown' && !priorKeys.has(row.importKey)
                    ? { ...row, reviewed: true }
                    : row,
                ),
              )
            }
          />
          {categoryGroup && (
            <Text style={{ color: colors.muted }}>
              Grouping changes which entries you see. Review all includes selected entries outside
              this group. Importing is a separate action.
            </Text>
          )}
          <Text style={{ color: colors.muted }}>
            Showing {visibleEntries.length ? page * 20 + 1 : 0}–
            {Math.min((page + 1) * 20, visibleEntries.length)} of {visibleEntries.length} entries
          </Text>
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <StatementAction
              title="Previous entries"
              colors={colors}
              disabled={busy || page === 0}
              onPress={() => setReviewPage(page - 1)}
            />
            <StatementAction
              title="Next entries"
              colors={colors}
              disabled={busy || (page + 1) * 20 >= visibleEntries.length}
              onPress={() => setReviewPage(page + 1)}
            />
          </View>
          {pageEntries.map(({ row, index }) => (
            <View key={index} style={card}>
              <Text
                style={{
                  color: colors.ink,
                }}
              >
                Row {index + 1} · {row.confidence} ·{' '}
                {{
                  preferred: 'Your category default',
                  default: 'Defaulted to Bills',
                  learned: 'Suggested from your history',
                  keywords: 'Suggested from description',
                  'statement AI': 'Suggested from statement',
                  manual: 'Your choice',
                  bulk: 'Assigned in bulk',
                  uncategorized: 'Choose a category',
                  transfer: 'No category needed',
                  unclassified: 'Choose a transaction type',
                }[row.method] || 'Choose a category'}
              </Text>
              <Text
                style={{
                  color: colors.muted,
                }}
              >
                {row.reference || 'No transaction reference'}
              </Text>
              <Text
                style={{
                  color: colors.ink,
                }}
              >
                Include
              </Text>
              <Switch
                value={row.include}
                disabled={busy}
                onValueChange={(include) =>
                  patch(index, {
                    include,
                  })
                }
              />
              {input('Date (YYYY-MM-DD)', row.date, (date) =>
                patch(index, {
                  date,
                  reviewed: false,
                }),
              )}
              {input('Description', row.description, (description) =>
                patch(index, {
                  description,
                  reviewed: false,
                }),
              )}
              {input('Amount', row.amount, (amount) =>
                patch(index, {
                  amount,
                  reviewed: false,
                }),
              )}
              <View
                style={{
                  flexDirection: 'row',
                  flexWrap: 'wrap',
                  gap: 8,
                }}
              >
                {['expense', 'income', 'transfer_in', 'transfer_out', 'unknown'].map((type) => (
                  <StatementAction
                    title={type.replace('_', ' ')}
                    onPress={() =>
                      patch(index, {
                        type,
                        categoryId: '',
                        reviewed: false,
                      })
                    }
                    selected={row.type === type}
                    disabled={busy || false}
                    colors={colors}
                    key={type.replace('_', ' ')}
                  />
                ))}
              </View>
              {['expense', 'income'].includes(row.type) &&
                data.categories
                  .filter((category) => category.type === row.type)
                  .map((category) => (
                    <StatementAction
                      title={category.name}
                      onPress={() =>
                        patch(index, {
                          categoryId: category.id,
                          reviewed: false,
                        })
                      }
                      selected={row.categoryId === category.id}
                      disabled={busy || false}
                      colors={colors}
                      key={category.name}
                    />
                  ))}
              <Text
                style={{
                  color: colors.ink,
                }}
              >
                Reviewed
              </Text>
              <Switch
                value={row.reviewed}
                disabled={busy}
                onValueChange={(reviewed) =>
                  patch(index, {
                    reviewed,
                  })
                }
              />
              {hasSimilarStatementRow(data, account, row) && (
                <>
                  <Text
                    style={{
                      color: colors.ink,
                    }}
                  >
                    Similar entry exists. Record another only if distinct.
                  </Text>
                  <Switch
                    value={row.allowSimilar}
                    disabled={busy}
                    onValueChange={(allowSimilar) =>
                      patch(index, {
                        allowSimilar,
                      })
                    }
                  />
                </>
              )}
            </View>
          ))}
          {!!problem && (
            <Text
              style={{
                color: colors.muted,
              }}
            >
              {problem}
            </Text>
          )}
          {plan.similar > 0 && (
            <Text style={{ color: colors.muted }}>
              Review {plan.similar} possible duplicate entries before continuing.
            </Text>
          )}
          {plan.conflicts > 0 && (
            <Text accessibilityRole="alert" style={{ color: colors.ink }}>
              A previously imported reference has conflicting details. Check the source before
              importing.
            </Text>
          )}
          {plan.newRows === 0 && (
            <Text style={{ color: colors.muted }}>
              Nothing new to import. Existing references will not be added again.
            </Text>
          )}
          {confirming && (
            <View style={card}>
              <Text style={{ color: colors.ink, fontFamily: FONT_FAMILY.heading }}>
                Confirm account update
              </Text>
              <Text style={{ color: colors.ink }}>
                Opening recorded funds: {money(plan.opening)}
                {'\n'}
                New money received: {money(plan.moneyReceived)}
                {'\n'}
                New money sent, including fees: {money(plan.moneySent)}
                {'\n'}
                Projected recorded closing: {money(plan.projectedClosing)}
              </Text>
              {plan.sourceClosing !== null && (
                <Text style={{ color: colors.muted }}>
                  Printed closing on {plan.comparisonDate}: {money(plan.sourceClosing)}. Difference:{' '}
                  {money(plan.difference)}.
                </Text>
              )}
              {plan.sourceClosing === null && (
                <Text style={{ color: colors.muted }}>
                  No printed closing balance is available for reconciliation.
                </Text>
              )}
              {plan.balanceMismatch && (
                <>
                  <Text accessibilityRole="alert" style={{ color: colors.ink }}>
                    The recorded closing does not match the statement. Check the starting balance,
                    excluded entries and overlapping statements before importing.
                  </Text>
                  <Text style={{ color: colors.muted }}>
                    I checked the difference and want to import the selected activity despite it.
                  </Text>
                  <Switch
                    accessibilityLabel="Accept statement balance difference"
                    value={acceptDifference}
                    disabled={busy}
                    onValueChange={setAcceptDifference}
                  />
                </>
              )}
              <Text style={{ color: colors.muted }}>
                This records selected activity. It does not overwrite your account balance with the
                printed statement balance.
              </Text>
              <StatementAction
                title="Back to review"
                colors={colors}
                disabled={busy}
                onPress={() => {
                  setConfirming(false)
                  setAcceptDifference(false)
                }}
              />
            </View>
          )}
          {
            <StatementAction
              title={confirming ? 'Confirm account update' : 'Review account update'}
              onPress={() =>
                run(async () => {
                  if (importBlocked)
                    throw new Error(
                      problem || 'Review duplicates and reference conflicts before importing.',
                    )
                  if (!confirming) {
                    setConfirming(true)
                    return
                  }
                  if (plan.balanceMismatch && !acceptDifference)
                    throw new Error(
                      'Review and acknowledge the balance difference before importing.',
                    )
                  const result = await saveStatement(supabase, {
                    walletId: account,
                    epoch: data.epoch,
                    currency: data.currency,
                    rows,
                    categories: data.categories,
                  })
                  if (!live.current) return
                  setSuccess({ saved: result.saved, skipped: result.skipped })
                  setRows([])
                  const fresh = await loadStatementData(supabase, userId)
                  if (live.current) {
                    setData(fresh)
                    setMessage(
                      `${result.saved} imported; ${result.skipped} already imported entries skipped.`,
                    )
                  }
                  await onSaved?.()
                })
              }
              selected={false}
              disabled={
                busy || importBlocked || (confirming && plan.balanceMismatch && !acceptDifference)
              }
              colors={colors}
              key={'Import selected transactions'}
            />
          }
          {
            <StatementAction
              title={'Discard preview'}
              onPress={() => {
                setRows([])
                setWarnings([])
              }}
              selected={false}
              disabled={busy || false}
              colors={colors}
              key={'Discard preview'}
            />
          }
        </View>
      )}
    </View>
  )
}
function StatementAction({ title, onPress, selected, disabled, colors }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{
        disabled,
        selected,
      }}
      disabled={disabled}
      onPress={onPress}
      style={{
        padding: 12,
        borderWidth: 1,
        borderColor: selected ? colors.green : colors.line,
        borderRadius: 10,
        opacity: disabled ? 0.5 : 1,
      }}
    >
      <Text
        style={{
          color: colors.ink,
        }}
      >
        {title}
      </Text>
    </Pressable>
  )
}
