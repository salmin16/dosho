// Supabase Edge Function (Deno): listing-expiry-worker
// Runs listing lifecycle maintenance (`process_listing_expiry_notices` + `purge_expired_listings`),
// dispatches queued pre-expiry extension emails to listing authors, and cleans up
// Supabase Storage objects belonging to permanently deleted expired posts.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': 'no-store',
    },
  })
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;')
}

function buildExpiryEmailHtml(params: {
  recipientName: string
  listingType: 'opportunity' | 'service'
  listingTitle: string
  referenceCode: string | null
  deadlineIso: string
  fullEditUrl: string
}): string {
  const kindLabel = params.listingType === 'service' ? 'Technical Service' : 'Mining Opportunity'
  const deadlineFormatted = new Date(params.deadlineIso).toUTCString()
  return `
  <div style="background-color:#F3EFE6;padding:32px 16px;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;color:#1C1917;">
    <div style="max-width:580px;margin:0 auto;background-color:#FAF8F5;border:1px solid #DDD4C4;border-radius:16px;padding:28px;">
      <p style="margin:0 0 8px;font-size:11px;font-weight:700;letter-spacing:0.14em;text-transform:uppercase;color:#B85D19;">
        MineConnect · Pre-Expiry Extension Notice
      </p>
      <h1 style="margin:0 0 14px;font-size:24px;font-weight:600;color:#1C1917;line-height:1.25;">
        Your ${escapeHtml(kindLabel)} expires soon
      </h1>
      <p style="margin:0 0 14px;font-size:14px;line-height:1.6;color:#44403C;">
        Hello ${escapeHtml(params.recipientName)},
      </p>
      <p style="margin:0 0 16px;font-size:14px;line-height:1.6;color:#44403C;">
        Your active listing <strong style="color:#1C1917;">${escapeHtml(params.listingTitle)}</strong>${params.referenceCode ? ` (${escapeHtml(params.referenceCode)})` : ''} is scheduled to expire on <strong style="color:#1C1917;">${escapeHtml(deadlineFormatted)}</strong>.
      </p>
      <div style="background-color:#F3EFE6;border:1px solid #DDD4C4;border-radius:12px;padding:14px 16px;margin:0 0 20px;font-size:13px;line-height:1.55;color:#44403C;">
        Once this deadline passes, the listing will be <strong style="color:#1C1917;">automatically removed</strong> from MineConnect Opportunities, Services, and the 31-Region GIS Map. To keep your listing live, edit it now and extend its deadline or switch it to <strong style="color:#1C1917;">Ongoing / Open-Ended</strong>.
      </div>
      <a href="${escapeHtml(params.fullEditUrl)}" style="display:inline-block;background-color:#B85D19;color:#FAF8F5;text-decoration:none;font-weight:600;font-size:14px;padding:12px 22px;border-radius:10px;">
        Edit Listing and Extend Deadline →
      </a>
      <p style="margin:22px 0 0;font-size:12px;color:#57534E;border-top:1px solid #E6DFD3;padding-top:14px;">
        MineConnect · Verified Tanzanian Mining Marketplace
      </p>
    </div>
  </div>`
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonRes({ ok: false, error: 'Method not allowed.' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseServiceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  const cronSecret = Deno.env.get('CRON_SECRET') ?? ''
  const resendApiKey = Deno.env.get('RESEND_API_KEY') ?? ''
  const fromEmail = Deno.env.get('ALERT_FROM_EMAIL') ?? 'MineConnect Alerts <alerts@mineconnect.tz>'
  const siteBaseUrl = (Deno.env.get('PUBLIC_SITE_URL') ?? 'https://salmin-three.vercel.app').replace(/\/$/, '')

  if (!supabaseUrl || !supabaseServiceKey) {
    return jsonRes({ ok: false, error: 'Supabase service environment not configured.' }, 503)
  }

  const authHeader = req.headers.get('authorization') ?? ''
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  const token = tokenMatch?.[1]?.trim() ?? ''

  let authorized = false
  if (token && (token === supabaseServiceKey || (cronSecret && token === cronSecret))) {
    authorized = true
  } else if (token && supabaseAnonKey) {
    const userClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
      global: { headers: { Authorization: `Bearer ${token}` } },
    })
    const { data: userData } = await userClient.auth.getUser(token)
    if (userData?.user) {
      const { data: isAdminRpc } = await userClient.rpc('is_admin')
      if (isAdminRpc === true) {
        authorized = true
      }
    }
  }

  if (!authorized) {
    return jsonRes({ ok: false, error: 'Unauthorized: Cron secret or Admin clearance required.' }, 401)
  }

  const adminClient = createClient(supabaseUrl, supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  })

  // 1. Run pre-expiry notice generation + permanent expired-row deletion
  const { data: maintenanceResult, error: maintErr } = await adminClient.rpc(
    'run_listing_lifecycle_maintenance',
  )
  if (maintErr) {
    return jsonRes({ ok: false, error: maintErr.message }, 500)
  }

  // 2. Dispatch pending pre-expiry author emails (when RESEND_API_KEY is configured)
  let emailsSent = 0
  let emailsSkipped = 0
  let emailsFailed = 0

  const { data: pendingEmails } = await adminClient
    .from('listing_expiry_email_queue')
    .select('*')
    .eq('status', 'pending')
    .lt('attempts', 3)
    .order('created_at', { ascending: true })
    .limit(25)

  for (const row of pendingEmails ?? []) {
    if (!resendApiKey) {
      emailsSkipped += 1
      continue
    }
    const fullEditUrl = `${siteBaseUrl}${row.edit_url || '/dashboard?tab=listings'}`
    try {
      const resp = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${resendApiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          from: fromEmail,
          to: [row.recipient_email],
          subject: `Action Required: "${row.listing_title}" expires soon on MineConnect`,
          html: buildExpiryEmailHtml({
            recipientName: row.recipient_name || 'MineConnect Member',
            listingType: row.listing_type === 'service' ? 'service' : 'opportunity',
            listingTitle: row.listing_title,
            referenceCode: row.reference_code,
            deadlineIso: row.deadline_at,
            fullEditUrl,
          }),
          text: `Your MineConnect listing "${row.listing_title}" expires on ${new Date(row.deadline_at).toUTCString()} and will be automatically removed unless you edit it and extend its deadline or switch it to Ongoing / Open-Ended: ${fullEditUrl}`,
        }),
      })
      if (resp.ok) {
        await adminClient
          .from('listing_expiry_email_queue')
          .update({
            status: 'sent',
            attempts: (row.attempts ?? 0) + 1,
            sent_at: new Date().toISOString(),
            last_error: null,
          })
          .eq('id', row.id)
        emailsSent += 1
      } else {
        const errText = await resp.text()
        await adminClient
          .from('listing_expiry_email_queue')
          .update({
            status: (row.attempts ?? 0) + 1 >= 3 ? 'failed' : 'pending',
            attempts: (row.attempts ?? 0) + 1,
            last_error: errText.slice(0, 400),
          })
          .eq('id', row.id)
        emailsFailed += 1
      }
    } catch (err) {
      await adminClient
        .from('listing_expiry_email_queue')
        .update({
          status: (row.attempts ?? 0) + 1 >= 3 ? 'failed' : 'pending',
          attempts: (row.attempts ?? 0) + 1,
          last_error: err instanceof Error ? err.message.slice(0, 400) : 'Email dispatch error',
        })
        .eq('id', row.id)
      emailsFailed += 1
    }
  }

  // 3. Clean up Supabase Storage attachment files for permanently deleted expired listings
  let storageDeleted = 0
  const { data: pendingFiles } = await adminClient
    .from('listing_storage_cleanup_queue')
    .select('*')
    .eq('status', 'pending')
    .order('created_at', { ascending: true })
    .limit(50)

  const byBucket = new Map<string, Array<{ id: string; path: string }>>()
  for (const item of pendingFiles ?? []) {
    const bucket = item.bucket_name || 'verification-documents'
    const list = byBucket.get(bucket) ?? []
    list.push({ id: item.id, path: item.storage_path })
    byBucket.set(bucket, list)
  }

  for (const [bucket, entries] of byBucket.entries()) {
    const { error: rmErr } = await adminClient.storage
      .from(bucket)
      .remove(entries.map((e) => e.path))
    const ids = entries.map((e) => e.id)
    if (!rmErr) {
      await adminClient
        .from('listing_storage_cleanup_queue')
        .update({ status: 'deleted', processed_at: new Date().toISOString() })
        .in('id', ids)
      storageDeleted += ids.length
    }
  }

  return jsonRes({
    ok: true,
    maintenance: maintenanceResult,
    emails: { sent: emailsSent, skipped: emailsSkipped, failed: emailsFailed },
    storage_deleted: storageDeleted,
  })
})
