import React, { useMemo, useState } from 'react'
import { Alert, ScrollView, StyleSheet, View } from 'react-native'
import Pressable from '../../platform/PlatformPressable'
import { Text, TextInput } from '../../components/ui/Typography'
import GlassSurface from '../../components/ui/GlassSurface'
import { supabase } from '../../lib/supabase'
import { newExpenseDraft, localDate } from '../../../../shared/expenseCapture'
import {
  createWallet,
  deleteWallet,
  reconcileWallet,
  transferWallets,
  updateWallet,
} from '../../../../shared/moneyService'

const money = (amount, currency) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).format(Number(amount) || 0)
const operation = () => ({
  requestId: newExpenseDraft().id,
  date: localDate(),
  fromWalletId: '',
  toWalletId: '',
  amount: '',
  fee: '0',
  feeCategoryId: '',
})
function Button({ title, onPress, colors, disabled, primary, danger }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityState={{ disabled: !!disabled }}
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.button,
        {
          borderColor: danger ? colors.red : primary ? colors.green : colors.line,
          backgroundColor: primary ? colors.green : colors.white,
          opacity: disabled ? 0.45 : 1,
        },
      ]}
    >
      <Text
        style={{
          color: primary ? colors.inverse : danger ? colors.red : colors.ink,
          fontSize: 12,
          fontWeight: '600',
        }}
      >
        {title}
      </Text>
    </Pressable>
  )
}
function Field({
  label,
  value,
  onChangeText,
  colors,
  placeholder,
  keyboardType = 'default',
  maxLength,
  children,
}) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
      {children || (
        <TextInput
          accessibilityLabel={label}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.muted}
          keyboardType={keyboardType}
          maxLength={maxLength}
          style={[
            styles.input,
            { color: colors.ink, borderColor: colors.line, backgroundColor: colors.paper },
          ]}
        />
      )}
    </View>
  )
}
function Pick({ label, options, value, onChange, colors, empty = 'Choose one' }) {
  return (
    <View style={styles.field}>
      <Text style={[styles.label, { color: colors.ink }]}>{label}</Text>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        contentContainerStyle={styles.picks}
      >
        {options.length ? (
          options.map((item) => (
            <Button
              key={item.id || item.value}
              title={item.label}
              colors={colors}
              primary={value === (item.id || item.value)}
              onPress={() => onChange(item.id || item.value)}
            />
          ))
        ) : (
          <Text style={[styles.empty, { color: colors.muted }]}>{empty}</Text>
        )}
      </ScrollView>
    </View>
  )
}

export default function MoneyPlanner({
  section,
  userId,
  money: finance,
  data,
  currency,
  colors,
  onSaved,
  queue = [],
  onSync,
  onRemoveQueue,
}) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [wallet, setWallet] = useState({
    id: newExpenseDraft().id,
    name: '',
    kind: 'cash',
    openingBalance: '0',
  })
  const [editing, setEditing] = useState(false)
  const [transfer, setTransfer] = useState(operation)
  const [reconcile, setReconcile] = useState({
    requestId: newExpenseDraft().id,
    walletId: '',
    actualBalance: '',
    note: '',
    date: localDate(),
  })
  const wallets = finance?.wallets || []
  const balance = wallets.reduce((sum, item) => sum + Number(item.balance || 0), 0)
  const categories = data?.categories || []
  const expenses = categories.filter((item) => item.type === 'expense')
  const walletOptions = wallets.map((item) => ({
    id: item.id,
    label: `${item.name} · ${money(item.balance, currency)}`,
  }))
  const expenseOptions = expenses.map((item) => ({ id: item.id, label: item.name }))

  async function run(action, success) {
    if (busy) return
    setBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(success)
      await onSaved?.()
    } catch (failure) {
      setError(failure?.message || 'Could not complete this action.')
    } finally {
      setBusy(false)
    }
  }
  const offlineCounts = useMemo(
    () => ({
      pending: queue
        .filter((item) => item.status === 'pending')
        .reduce((sum, item) => sum + item.rows.length, 0),
      failed: queue
        .filter((item) => item.status === 'failed')
        .reduce((sum, item) => sum + item.rows.length, 0),
    }),
    [queue],
  )
  const feedback = (
    <>
      {error ? (
        <Text accessibilityRole="alert" style={[styles.feedback, { color: colors.red }]}>
          {error}
        </Text>
      ) : null}
      {notice ? (
        <Text accessibilityRole="status" style={[styles.feedback, { color: colors.green }]}>
          {notice}
        </Text>
      ) : null}
    </>
  )

  if (section === 'Offline entries')
    return (
      <View style={styles.wrap}>
        {feedback}
        <Card colors={colors} title="Pending and synced entries">
          <Text style={[styles.copy, { color: colors.muted }]}>
            Your pending entries stay on this device until they sync. If an entry needs review, open
            it to see what to fix before retrying.
          </Text>
          <Text style={[styles.metric, { color: colors.ink }]}>
            {offlineCounts.pending} pending · {offlineCounts.failed} need review
          </Text>
          <View style={styles.actions}>
            <Button
              title="Sync now"
              colors={colors}
              primary
              disabled={busy || !queue.length}
              onPress={() => run(onSync, 'Sync finished. Review any failed entries below.')}
            />
          </View>
        </Card>
        {queue.length ? (
          queue.map((batch) => (
            <Card
              key={batch.id}
              colors={colors}
              title={`${batch.rows.length} ${batch.rows.length === 1 ? 'record' : 'records'} · ${batch.status}`}
            >
              <Text style={[styles.copy, { color: batch.stale ? colors.red : colors.muted }]}>
                {batch.error ||
                  `Saved on ${String(batch.createdAt || '').slice(0, 16)}. ${batch.status === 'synced' ? 'Safely synced.' : 'Will retry when connected.'}`}
              </Text>
              <View style={styles.actions}>
                <Button
                  title="Remove from device"
                  colors={colors}
                  danger
                  disabled={busy}
                  onPress={() =>
                    Alert.alert(
                      'Remove offline entry?',
                      'This only removes the local queued record. Synced transactions remain saved.',
                      [
                        { text: 'Cancel', style: 'cancel' },
                        {
                          text: 'Remove',
                          style: 'destructive',
                          onPress: () => onRemoveQueue?.(batch.id),
                        },
                      ],
                    )
                  }
                />
              </View>
            </Card>
          ))
        ) : (
          <Empty colors={colors} text="No offline records are waiting to sync." />
        )}
      </View>
    )

  if (section === 'Wallets')
    return (
      <View style={styles.wrap}>
        {feedback}
        <Metrics colors={colors} values={[['TOTAL BALANCE', money(balance, currency)]]} />
        {wallets.map((item) => (
          <Card key={item.id} colors={colors} title={item.name}>
            <Text
              style={[
                styles.balance,
                { color: Number(item.balance) < 0 ? colors.red : colors.green },
              ]}
            >
              {money(item.balance, currency)}
            </Text>
            <Text style={[styles.copy, { color: colors.muted }]}>
              {item.kind === 'momo' ? 'Mobile Money' : item.kind} · Opening balance{' '}
              {money(item.opening_balance, currency)}
            </Text>
            <View style={styles.actions}>
              <Button
                title="Edit"
                colors={colors}
                disabled={busy}
                onPress={() => {
                  setWallet({
                    id: item.id,
                    name: item.name,
                    kind: item.kind,
                    openingBalance: String(item.opening_balance),
                  })
                  setEditing(true)
                }}
              />
              <Button
                title="Delete empty wallet"
                colors={colors}
                danger
                disabled={busy}
                onPress={() =>
                  Alert.alert(
                    'Delete wallet?',
                    'Wallets with transactions, transfers, or debt activity cannot be deleted.',
                    [
                      { text: 'Cancel', style: 'cancel' },
                      {
                        text: 'Delete',
                        style: 'destructive',
                        onPress: () =>
                          run(() => deleteWallet(supabase, userId, item.id), 'Wallet deleted.'),
                      },
                    ],
                  )
                }
              />
            </View>
          </Card>
        ))}
        <Card colors={colors} title={editing ? 'Edit wallet' : 'Add a wallet'}>
          <Field
            label="Wallet name"
            colors={colors}
            value={wallet.name}
            onChangeText={(value) => setWallet((current) => ({ ...current, name: value }))}
            placeholder="e.g. MTN MoMo"
            maxLength={80}
          />
          <Pick
            label="Wallet type"
            colors={colors}
            value={wallet.kind}
            onChange={(kind) => setWallet((current) => ({ ...current, kind }))}
            options={[
              { id: 'cash', label: 'Cash' },
              { id: 'bank', label: 'Bank' },
              { id: 'momo', label: 'Mobile Money' },
              { id: 'other', label: 'Other' },
            ]}
          />
          {!editing && (
            <Field
              label={`Opening balance (${currency})`}
              colors={colors}
              value={wallet.openingBalance}
              onChangeText={(value) =>
                setWallet((current) => ({ ...current, openingBalance: value }))
              }
              keyboardType="decimal-pad"
            />
          )}
          <Text style={[styles.copy, { color: colors.muted }]}>
            Opening balances are not income. Use a balance check for later corrections.
          </Text>
          <View style={styles.actions}>
            <Button
              title="Save wallet"
              colors={colors}
              primary
              disabled={busy}
              onPress={() =>
                run(async () => {
                  if (editing) await updateWallet(supabase, userId, wallet)
                  else await createWallet(supabase, userId, wallet)
                  setWallet({
                    id: newExpenseDraft().id,
                    name: '',
                    kind: 'cash',
                    openingBalance: '0',
                  })
                  setEditing(false)
                }, 'Wallet saved.')
              }
            />
          </View>
        </Card>
        <Card colors={colors} title="Move money between wallets">
          <Pick
            label="From"
            colors={colors}
            value={transfer.fromWalletId}
            onChange={(value) => setTransfer((current) => ({ ...current, fromWalletId: value }))}
            options={walletOptions}
            empty="Add wallets first"
          />
          <Pick
            label="To"
            colors={colors}
            value={transfer.toWalletId}
            onChange={(value) => setTransfer((current) => ({ ...current, toWalletId: value }))}
            options={walletOptions}
          />
          <Field
            label="Amount"
            colors={colors}
            value={transfer.amount}
            onChangeText={(value) => setTransfer((current) => ({ ...current, amount: value }))}
            keyboardType="decimal-pad"
          />
          <Field
            label="Transfer fee (optional)"
            colors={colors}
            value={transfer.fee}
            onChangeText={(value) => setTransfer((current) => ({ ...current, fee: value }))}
            keyboardType="decimal-pad"
          />
          {Number(transfer.fee) > 0 && (
            <Pick
              label="Fee category"
              colors={colors}
              value={transfer.feeCategoryId}
              onChange={(value) => setTransfer((current) => ({ ...current, feeCategoryId: value }))}
              options={expenseOptions}
            />
          )}
          <View style={styles.actions}>
            <Button
              title="Record transfer"
              colors={colors}
              primary
              disabled={busy || wallets.length < 2}
              onPress={() =>
                run(async () => {
                  await transferWallets(supabase, userId, transfer)
                  setTransfer(operation())
                }, 'Transfer recorded. Only the fee is an expense.')
              }
            />
          </View>
        </Card>
        <Card colors={colors} title="Check a recorded balance">
          <Text style={[styles.copy, { color: colors.muted }]}>
            Compare a wallet’s actual balance with SpendWise. Investigate missing expenses first; a
            correction remains an audited balance adjustment.
          </Text>
          <Pick
            label="Wallet"
            colors={colors}
            value={reconcile.walletId}
            onChange={(value) => setReconcile((current) => ({ ...current, walletId: value }))}
            options={walletOptions}
          />
          <Field
            label="Actual balance"
            colors={colors}
            value={reconcile.actualBalance}
            onChangeText={(value) =>
              setReconcile((current) => ({ ...current, actualBalance: value }))
            }
            keyboardType="decimal-pad"
          />
          <Field
            label="Reason"
            colors={colors}
            value={reconcile.note}
            onChangeText={(value) => setReconcile((current) => ({ ...current, note: value }))}
            maxLength={500}
          />
          <View style={styles.actions}>
            <Button
              title="Record correction"
              colors={colors}
              disabled={busy}
              onPress={() =>
                run(async () => {
                  await reconcileWallet(supabase, userId, reconcile)
                  setReconcile({
                    requestId: newExpenseDraft().id,
                    walletId: '',
                    actualBalance: '',
                    note: '',
                    date: localDate(),
                  })
                }, 'Balance correction recorded.')
              }
            />
          </View>
        </Card>
      </View>
    )

  return null
}

function Card({ colors, title, children }) {
  return (
    <GlassSurface
      variant="card"
      colorScheme={colors.ink === '#edf3ef' ? 'dark' : 'light'}
      style={styles.card}
    >
      <Text style={[styles.title, { color: colors.ink }]}>{title}</Text>
      {children}
    </GlassSurface>
  )
}
function Empty({ colors, text }) {
  return (
    <View style={[styles.card, { backgroundColor: colors.white, borderColor: colors.line }]}>
      <Text style={[styles.copy, { color: colors.muted }]}>{text}</Text>
    </View>
  )
}
function Metrics({ colors, values }) {
  return (
    <View style={styles.metrics}>
      {values.map(([label, value]) => (
        <View
          key={label}
          style={[styles.metricCard, { backgroundColor: colors.white, borderColor: colors.line }]}
        >
          <Text style={[styles.metricLabel, { color: colors.muted }]}>{label}</Text>
          <Text style={[styles.metric, { color: colors.ink }]}>{value}</Text>
        </View>
      ))}
    </View>
  )
}

const styles = StyleSheet.create({
  wrap: { gap: 14 },
  feedback: { fontSize: 13, lineHeight: 20, marginBottom: 2 },
  card: { borderWidth: 1, borderRadius: 18, padding: 18, marginBottom: 14 },
  title: { fontSize: 17, fontWeight: '600', marginBottom: 12 },
  subtitle: { fontSize: 15, fontWeight: '600', marginVertical: 10 },
  copy: { fontSize: 13, lineHeight: 20, marginBottom: 10 },
  balance: { fontSize: 28, fontWeight: '600', marginBottom: 8 },
  field: { marginBottom: 13 },
  label: { fontSize: 12, fontWeight: '600', marginBottom: 7 },
  input: {
    minHeight: 46,
    borderWidth: 1,
    borderRadius: 11,
    paddingHorizontal: 12,
    paddingVertical: 10,
    fontSize: 15,
  },
  picks: { gap: 8 },
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: 8, marginTop: 4, marginBottom: 8 },
  button: {
    minHeight: 40,
    borderWidth: 1,
    borderRadius: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
    justifyContent: 'center',
    alignItems: 'center',
  },
  metrics: { flexDirection: 'row', flexWrap: 'wrap', gap: 10, marginBottom: 2 },
  metricCard: { borderWidth: 1, borderRadius: 14, padding: 14, minWidth: 150, flexGrow: 1 },
  metricLabel: { fontSize: 10, fontWeight: '600', letterSpacing: 0.6, marginBottom: 8 },
  metric: { fontSize: 20, fontWeight: '600', marginBottom: 8 },
  allocation: { borderWidth: 1, borderRadius: 12, padding: 12, marginTop: 10 },
  empty: { fontSize: 13, paddingVertical: 8 },
})
