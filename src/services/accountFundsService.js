import { requireSupabase } from '../lib/supabaseClient.js'
import { recordedFunds } from '../../shared/statementMonthly.js'

export async function getRecordedAccountFunds(userId) {
  const client = requireSupabase()
  const identity = await client.auth.getUser()
  if (identity.error || identity.data?.user?.id !== userId)
    throw new Error('Sign in again to load account funds.')
  const wallets = await client.rpc('get_wallet_balances')
  if (wallets.error || !Array.isArray(wallets.data))
    throw new Error('Could not load recorded account balances.')
  const unassigned = []
  let count = null
  while (true) {
    const result = await client
      .from('transactions')
      .select('id,type,amount,wallet_id', { count: 'exact' })
      .eq('user_id', userId)
      .is('wallet_id', null)
      .order('id')
      .range(unassigned.length, unassigned.length + 999)
    if (
      result.error ||
      !Array.isArray(result.data) ||
      !Number.isSafeInteger(result.count) ||
      (count !== null && result.count !== count)
    )
      throw new Error('Could not load complete unassigned activity. Reload to retry.')
    count = result.count
    unassigned.push(...result.data)
    if (unassigned.length === count) break
    if (!result.data.length || unassigned.length > count || unassigned.length >= 50000)
      throw new Error('Unassigned activity is incomplete or too large.')
  }
  return {
    total: recordedFunds(wallets.data, unassigned),
    accounts: wallets.data.length,
    unassignedCount: unassigned.length,
    wallets: wallets.data,
  }
}
