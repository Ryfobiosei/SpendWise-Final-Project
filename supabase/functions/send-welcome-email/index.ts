import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Content-Type': 'application/json',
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

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), { status, headers: corsHeaders })
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed.' })

  const authorization = request.headers.get('Authorization') || ''
  const accessToken = authorization.match(/^Bearer\s+(.+)$/i)?.[1]
  if (!accessToken) return reply(401, { error: 'Sign in before requesting a welcome email.' })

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
    console.error('Welcome email function is missing Supabase or Resend configuration.')
    return reply(503, { error: 'Welcome email delivery is not configured.' })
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
    .from('welcome_email_deliveries')
    .insert({ user_id: user.id })
  if (claimError?.code === '23505') return reply(200, { ok: true, alreadySent: true })
  if (claimError) {
    console.error('Could not reserve a welcome email delivery.', claimError.message)
    return reply(500, { error: 'Could not prepare the welcome email.' })
  }

  try {
    const emailResponse = await fetch('https://api.resend.com/emails', {
      method: 'POST',
      headers: { Authorization: `Bearer ${resendApiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        from: fromAddress,
        to: [user.email],
        subject: 'Your SpendWise account has been created',
        text: 'A SpendWise account has been created using this email address. If you created the account, no further action is needed. If you did not create it, you can disregard this message or contact SpendWise support.\n\nRegards,\nThe SpendWise Team',
        html: '<!doctype html><html lang="en"><body style="margin:0;padding:32px 16px;background:#f4f7f5;font-family:Arial,Helvetica,sans-serif;color:#18352d"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:560px;margin:0 auto;background:#ffffff;border:1px solid #e2e9e5;border-radius:12px"><tr><td style="padding:28px 32px 12px;font-size:18px;font-weight:700;letter-spacing:.2px;color:#176b50">SpendWise</td></tr><tr><td style="padding:12px 32px 32px"><h1 style="margin:0 0 20px;font-size:24px;line-height:1.3;color:#18352d">Your account has been created</h1><p style="margin:0 0 16px;font-size:15px;line-height:1.7">A SpendWise account has been created using this email address.</p><p style="margin:0 0 16px;font-size:15px;line-height:1.7">If you created the account, no further action is needed.</p><p style="margin:0 0 24px;font-size:15px;line-height:1.7">If you did not create it, you can disregard this message or contact SpendWise support.</p><p style="margin:0;font-size:15px;line-height:1.7">Regards,<br>The SpendWise Team</p></td></tr></table></body></html>',
      }),
    })
    if (!emailResponse.ok) {
      const detail = await emailResponse.text()
      console.error('Resend rejected the welcome email.', emailResponse.status, detail)
      await admin.from('welcome_email_deliveries').delete().eq('user_id', user.id)
      return reply(502, { error: 'The welcome email could not be delivered.' })
    }
  } catch (error) {
    console.error('Welcome email request failed.', error)
    await admin.from('welcome_email_deliveries').delete().eq('user_id', user.id)
    return reply(502, { error: 'The welcome email could not be delivered.' })
  }

  const { error: markSentError } = await admin
    .from('welcome_email_deliveries')
    .update({ sent_at: new Date().toISOString() })
    .eq('user_id', user.id)
  if (markSentError)
    console.error('Email was sent but delivery state could not be updated.', markSentError.message)
  return reply(200, { ok: true })
})
