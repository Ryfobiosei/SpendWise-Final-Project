import { createClient } from 'npm:@supabase/supabase-js@2'

const headers = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers })
}

function readKey(directNames: string[], mapName: string) {
  for (const name of directNames) {
    const direct = Deno.env.get(name)
    if (direct) return direct
  }
  try {
    const keys = JSON.parse(Deno.env.get(mapName) || '{}')
    return keys.default || Object.values(keys)[0]
  } catch {
    return undefined
  }
}

function escapeHtml(value: string) {
  const entities: Record<string, string> = {
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  }
  return value.replace(/[&<>"']/g, (character) => entities[character])
}

function validDate(value: unknown) {
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return false
  const date = new Date(`${value}T00:00:00.000Z`)
  return (
    Number.isFinite(date.getTime()) &&
    date.toISOString().slice(0, 10) === value &&
    date.getUTCDay() === 1
  )
}

function currentUtcWeekStart() {
  const date = new Date()
  date.setUTCHours(0, 0, 0, 0)
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7))
  return date.toISOString().slice(0, 10)
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })

  const accessToken = (request.headers.get('Authorization') || '').match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) return reply(401, { error: 'Sign in before requesting a weekly summary.' })

  let body: { weekStart?: unknown }
  try {
    body = await request.json()
  } catch {
    return reply(400, { error: 'Choose a valid week.' })
  }
  const weekStart = body?.weekStart
  if (!validDate(weekStart) || (weekStart as string) > currentUtcWeekStart()) {
    return reply(400, { error: 'Choose a current or previous week beginning on Monday.' })
  }
  const weekEndDate = new Date(`${weekStart}T00:00:00.000Z`)
  weekEndDate.setUTCDate(weekEndDate.getUTCDate() + 6)
  const weekEnd = weekEndDate.toISOString().slice(0, 10)

  // Use the project that hosts this function: the app's amque project.
  const supabaseUrl = Deno.env.get('SUPABASE_URL')
  const publishableKey = readKey(
    ['SUPABASE_PUBLISHABLE_KEY', 'SUPABASE_ANON_KEY'],
    'SUPABASE_PUBLISHABLE_KEYS',
  )
  const secretKey = readKey(
    ['SUPABASE_SECRET_KEY', 'SUPABASE_SERVICE_ROLE_KEY'],
    'SUPABASE_SECRET_KEYS',
  )
  const resendApiKey = Deno.env.get('RESEND_API_KEY')
  const fromAddress = Deno.env.get('WELCOME_EMAIL_FROM')
  if (!supabaseUrl || !publishableKey || !secretKey || !resendApiKey || !fromAddress) {
    console.error('Weekly summary email function is missing Supabase or Resend configuration.')
    return reply(503, { error: 'Weekly email delivery is not configured.' })
  }

  const authClient = createClient(supabaseUrl, publishableKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { data: userResult, error: authError } = await authClient.auth.getUser(accessToken)
  const user = userResult.user
  if (authError || !user?.email)
    return reply(401, { error: 'Your sign-in session is invalid or has no email address.' })

  const admin = createClient(supabaseUrl, secretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })
  const { error: claimError } = await admin
    .from('weekly_summary_email_deliveries')
    .insert({ user_id: user.id, week_start: weekStart })
  if (claimError?.code === '23505') return reply(200, { ok: true, alreadySent: true })
  if (claimError) {
    console.error('Could not reserve weekly summary email delivery.', claimError.message)
    return reply(500, {
      error: 'Could not prepare the weekly email. Apply the weekly summary SQL in Supabase.',
    })
  }

  try {
    const [{ data: transactions, error: transactionError }, { data: profile }] = await Promise.all([
      admin
        .from('transactions')
        .select(
          'type,amount,category:categories!transactions_category_matches_owner_and_type(name)',
        )
        .eq('user_id', user.id)
        .gte('transaction_date', weekStart)
        .lte('transaction_date', weekEnd),
      admin.from('profiles').select('currency').eq('id', user.id).maybeSingle(),
    ])
    if (transactionError) throw new Error('Could not load this week’s transactions.')

    const rows = transactions || []
    const income = rows.reduce(
      (sum, row) => sum + (row.type === 'income' ? Number(row.amount) : 0),
      0,
    )
    const expenses = rows.reduce(
      (sum, row) => sum + (row.type === 'expense' ? Number(row.amount) : 0),
      0,
    )
    const categories = new Map<string, number>()
    for (const row of rows) {
      if (row.type !== 'expense') continue
      const name = row.category?.name || 'Uncategorized'
      categories.set(name, (categories.get(name) || 0) + Number(row.amount))
    }
    const topCategories = [...categories.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5)
    const currency = ['GHS', 'USD', 'EUR', 'GBP'].includes(profile?.currency)
      ? profile.currency
      : 'GHS'
    const money = (value: number) =>
      new Intl.NumberFormat('en', { style: 'currency', currency }).format(value)
    const dateRange = `${weekStart} to ${weekEnd}`
    const categoryText = topCategories.length
      ? topCategories.map(([name, total]) => `${name}: ${money(total)}`).join('\n')
      : 'No expense activity recorded.'
    const categoryHtml = topCategories.length
      ? topCategories
          .map(
            ([name, total]) =>
              `<li style="padding:6px 0">${escapeHtml(name)} <strong style="float:right">${money(total)}</strong></li>`,
          )
          .join('')
      : '<li style="padding:6px 0">No expense activity recorded.</li>'
    const response = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromAddress,
        to: [user.email],
        subject: `Your SpendWise weekly summary · ${dateRange}`,
        text: `Your SpendWise activity summary for ${dateRange}\n\nIncome: ${money(income)}\nExpenses: ${money(expenses)}\nNet activity: ${money(income - expenses)}\nTransactions: ${rows.length}\n\nExpense categories\n${categoryText}\n\nRegards,\nThe SpendWise Team`,
        html: `<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#f4f7f5;font-family:Arial,Helvetica,sans-serif;color:#18352d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#fff;border:1px solid #e2e9e5;border-radius:12px"><tr><td style="padding:28px 32px 12px;font-size:18px;font-weight:700;color:#176b50">SpendWise</td></tr><tr><td style="padding:12px 32px 30px"><p style="margin:0 0 8px;color:#72847a;font-size:12px">WEEKLY ACTIVITY · ${escapeHtml(dateRange)}</p><h1 style="margin:0 0 20px;font-size:24px;color:#18352d">Your week at a glance</h1><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="border-collapse:collapse"><tr><td style="padding:10px 0;border-bottom:1px solid #e9efea">Income</td><td align="right" style="padding:10px 0;border-bottom:1px solid #e9efea"><strong>${money(income)}</strong></td></tr><tr><td style="padding:10px 0;border-bottom:1px solid #e9efea">Expenses</td><td align="right" style="padding:10px 0;border-bottom:1px solid #e9efea"><strong>${money(expenses)}</strong></td></tr><tr><td style="padding:10px 0;border-bottom:1px solid #e9efea">Net activity</td><td align="right" style="padding:10px 0;border-bottom:1px solid #e9efea"><strong>${money(income - expenses)}</strong></td></tr><tr><td style="padding:10px 0">Transactions</td><td align="right" style="padding:10px 0"><strong>${rows.length}</strong></td></tr></table><h2 style="margin:24px 0 8px;font-size:15px">Expense categories</h2><ul style="margin:0;padding-left:18px;color:#52685c">${categoryHtml}</ul><p style="margin:25px 0 0;color:#718178;font-size:13px">Regards,<br>The SpendWise Team</p></td></tr></table></body></html>`,
      }),
    })
    if (!response.ok) {
      console.error('Resend rejected weekly summary.', response.status, await response.text())
      await admin
        .from('weekly_summary_email_deliveries')
        .delete()
        .eq('user_id', user.id)
        .eq('week_start', weekStart)
      return reply(502, { error: 'The weekly summary email could not be delivered.' })
    }
  } catch (error) {
    console.error('Weekly summary email failed.', error)
    await admin
      .from('weekly_summary_email_deliveries')
      .delete()
      .eq('user_id', user.id)
      .eq('week_start', weekStart)
    return reply(502, {
      error:
        error instanceof Error ? error.message : 'The weekly summary email could not be delivered.',
    })
  }

  const { error: markSentError } = await admin
    .from('weekly_summary_email_deliveries')
    .update({ sent_at: new Date().toISOString() })
    .eq('user_id', user.id)
    .eq('week_start', weekStart)
  if (markSentError)
    console.error('Email was sent but delivery state could not be updated.', markSentError.message)
  return reply(200, { ok: true })
})
