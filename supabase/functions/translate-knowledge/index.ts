// Supabase Edge Function: Admin-authenticated Knowledge & News Desk auto-translation
// Project: iapqpsxodlhvhdfsftqi
// Verifies caller JWT + `public.is_admin()` and translates freeform Markdown & metadata
// across `en`, `sw`, and `es` while preserving Tanzanian mining terminology verbatim.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2.49.1'

type LangCode = 'en' | 'sw' | 'es'

interface AttachmentInput {
  id: string
  label: string
}

interface TranslateRequestPayload {
  title?: string
  subtopic_tag?: string
  summary?: string
  body_content?: string
  source_authority?: string
  checklist?: string[]
  attachments?: AttachmentInput[]
  source_lang?: LangCode
  target_langs?: LangCode[]
}

interface LocalizedEntry {
  title: string
  subtopic_tag: string
  summary: string
  body_content: string
  source_authority: string
  checklist: string[]
}

const VALID_LANGS: readonly LangCode[] = ['en', 'sw', 'es']
const MAX_TOTAL_CHARS = 45000
const TRANSLATE_TIMEOUT_MS = 7000

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type, x-supabase-api-version',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

const PROTECTED_MINING_TERMS: readonly RegExp[] = [
  /https?:\/\/[^\s)]+/gi,
  /\bportal\.madini\.go\.tz\b/gi,
  /\bTume ya Madini\b/gi,
  /\bMasoko ya Madini\b/gi,
  /\bInstitutional\s*\/\s*JV Desk\b/gi,
  /\bOperator Pro\b/gi,
  /\bMineConnect\b/gi,
  /\bLocal Content\b/gi,
  /\bNI\s*43-101\b/gi,
  /\bArc\s*1960\b/gi,
  /\bWGS84\b/gi,
  /\bCap\.\s*123\b/gi,
  /\b(?:PML|SML|ML|PL|NEMC|ERB|TGS|GePG|BRELA|NIDA|TRA|TIN|TMIC|UDSM|SoMG|MRI|VETA|GST|LBMA|LME|CSR|EIA|JORC|RMO|LGA|OTP|XRF)\b/g,
]

function jsonRes(body: Record<string, unknown>, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  })
}

function isLangCode(v: unknown): v is LangCode {
  return v === 'en' || v === 'sw' || v === 'es'
}

function detectSourceLanguage(sample: string): LangCode {
  const words = sample.toLowerCase().match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  const swWords = new Set([
    'na', 'kwa', 'ya', 'wa', 'za', 'katika', 'kwenye', 'au', 'ni', 'kama', 'hadi',
    'madini', 'leseni', 'tume', 'uchimbaji', 'wachimbaji', 'sheria', 'kifungu',
    'mrabaha', 'maombi', 'serikali', 'nyaraka', 'mwongozo', 'taarifa', 'mkoa',
    'wilaya', 'kampuni', 'fursa', 'huduma', 'uthibitishaji', 'malipo', 'habari',
    'sekta', 'matangazo', 'dhahabu', 'vito', 'kadasta',
  ])
  const esWords = new Set([
    'el', 'la', 'los', 'las', 'de', 'del', 'para', 'con', 'por', 'una', 'que',
    'minería', 'mineria', 'licencia', 'licencias', 'cumplimiento', 'regalías',
    'guía', 'noticias', 'aviso', 'solicitud', 'verificación', 'documentos',
    'derechos', 'comercio', 'educación', 'empresa', 'ley', 'mercado',
  ])
  const enWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'under', 'that', 'this', 'are', 'must',
    'mining', 'mineral', 'licence', 'license', 'royalty', 'compliance',
    'verification', 'application', 'guide', 'notice', 'brief', 'sector',
    'commission', 'statutory', 'renewal', 'company', 'opportunities', 'services',
  ])

  let sw = 0
  let es = 0
  let en = 0
  for (const w of words) {
    if (swWords.has(w)) sw += 1
    if (esWords.has(w)) es += 1
    if (enWords.has(w)) en += 1
  }
  if (/[ñáéíóúü¿¡]/i.test(sample)) es += 3
  if (sw > en && sw >= es && sw >= 2) return 'sw'
  if (es > en && es > sw && es >= 2) return 'es'
  return 'en'
}

function protectTerms(input: string): { masked: string; tokens: string[] } {
  const tokens: string[] = []
  const pushToken = (val: string): string => {
    const idx = tokens.length
    tokens.push(val)
    return `MCX${idx}X`
  }
  let masked = input
  masked = masked.replace(/`[^`]+`/g, (m) => pushToken(m))
  masked = masked.replace(/\]\((https?:\/\/[^\s)]+)\)/g, (_m, url: string) => `](${pushToken(url)})`)
  for (const rx of PROTECTED_MINING_TERMS) {
    masked = masked.replace(rx, (m) => pushToken(m))
  }
  return { masked, tokens }
}

function restoreTerms(translated: string, tokens: string[]): string {
  return translated.replace(/MCX\s*(\d+)\s*X/gi, (match, numStr: string) => {
    const idx = Number(numStr)
    return Number.isInteger(idx) && idx >= 0 && idx < tokens.length ? tokens[idx] : match
  })
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), TRANSLATE_TIMEOUT_MS)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } finally {
    clearTimeout(timer)
  }
}

async function translatePlainChunk(
  text: string,
  from: LangCode,
  to: LangCode,
): Promise<{ text: string; provider: string }> {
  if (!text.trim() || from === to) return { text, provider: 'identity' }
  const { masked, tokens } = protectTerms(text)

  try {
    const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(masked)}`
    const res = await fetchWithTimeout(gtxUrl, { method: 'GET', headers: { Accept: 'application/json' } })
    if (res.ok) {
      const data = (await res.json()) as unknown
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = (data[0] as Array<[string | null]>)
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
        if (joined.trim()) return { text: restoreTerms(joined, tokens), provider: 'gtx' }
      }
    }
  } catch {
    // fallback below
  }

  if (masked.length <= 480) {
    try {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(masked)}&langpair=${encodeURIComponent(`${from}|${to}`)}`
      const res = await fetchWithTimeout(mmUrl, { method: 'GET', headers: { Accept: 'application/json' } })
      if (res.ok) {
        const data = (await res.json()) as { responseData?: { translatedText?: string } }
        const out = data?.responseData?.translatedText
        if (typeof out === 'string' && out.trim()) {
          return { text: restoreTerms(out, tokens), provider: 'mymemory' }
        }
      }
    } catch {
      // fallback below
    }
  }

  return { text, provider: 'fallback' }
}

async function translateSegments(
  segments: string[],
  from: LangCode,
  to: LangCode,
): Promise<{ values: string[]; provider: string }> {
  if (from === to || segments.length === 0) return { values: [...segments], provider: 'identity' }
  const out: string[] = new Array(segments.length).fill('')
  const nonEmpty: number[] = []
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].trim()) nonEmpty.push(i)
    else out[i] = segments[i]
  }
  if (nonEmpty.length === 0) return { values: out, provider: 'identity' }

  let provider = 'gtx'
  const SEP = '\nMCSEP99\n'
  let cursor = 0
  while (cursor < nonEmpty.length) {
    const batch: number[] = []
    let batchLen = 0
    while (cursor < nonEmpty.length) {
      const idx = nonEmpty[cursor]
      const seg = segments[idx]
      const nextLen = batchLen + seg.length + (batch.length > 0 ? SEP.length : 0)
      if (batch.length > 0 && nextLen > 1400) break
      batch.push(idx)
      batchLen = nextLen
      cursor += 1
      if (seg.length >= 1400) break
    }
    if (batch.length === 1) {
      const single = await translatePlainChunk(segments[batch[0]], from, to)
      out[batch[0]] = single.text
      if (single.provider !== 'identity') provider = single.provider
      continue
    }
    const res = await translatePlainChunk(batch.map((i) => segments[i]).join(SEP), from, to)
    if (res.provider !== 'identity') provider = res.provider
    const parts = res.text.split(/\s*MCSEP99\s*/i)
    if (parts.length === batch.length) {
      for (let k = 0; k < batch.length; k++) out[batch[k]] = parts[k].trim()
    } else {
      for (const idx of batch) {
        const single = await translatePlainChunk(segments[idx], from, to)
        out[idx] = single.text
      }
    }
  }
  return { values: out, provider }
}

async function translateMarkdownBody(
  body: string,
  from: LangCode,
  to: LangCode,
): Promise<{ text: string; provider: string }> {
  const clean = body.replace(/\r\n/g, '\n')
  if (!clean.trim() || from === to) return { text: clean, provider: 'identity' }

  const lines = clean.split('\n')
  type LinePlan =
    | { kind: 'raw'; raw: string }
    | { kind: 'prefixed'; prefix: string; segIdx: number }
    | { kind: 'image'; url: string; segIdx: number }
    | { kind: 'table'; cellIndices: number[] }

  const plans: LinePlan[] = []
  const segments: string[] = []

  for (const line of lines) {
    const trimmed = line.trim()
    if (!trimmed || /^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      plans.push({ kind: 'raw', raw: line })
      continue
    }
    const imgMatch = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(trimmed)
    if (imgMatch) {
      const cap = imgMatch[1].trim()
      if (!cap) plans.push({ kind: 'raw', raw: trimmed })
      else {
        plans.push({ kind: 'image', url: imgMatch[2], segIdx: segments.length })
        segments.push(cap)
      }
      continue
    }
    if (
      trimmed.includes('|') &&
      trimmed.replace(/^\||\|$/g, '').split('|').every((c) => /^:?-{2,}:?$/.test(c.trim()))
    ) {
      plans.push({ kind: 'raw', raw: line })
      continue
    }
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length >= 3) {
      const cells = trimmed.slice(1, -1).split('|').map((c) => c.trim())
      const cellIndices: number[] = []
      for (const cell of cells) {
        cellIndices.push(segments.length)
        segments.push(cell)
      }
      plans.push({ kind: 'table', cellIndices })
      continue
    }
    const prefixMatch = /^(\s*(?:#{1,3}\s+|>\s+|\d+\.\s+|[-*•]\s+))(.+)$/.exec(line)
    if (prefixMatch) {
      plans.push({ kind: 'prefixed', prefix: prefixMatch[1], segIdx: segments.length })
      segments.push(prefixMatch[2])
      continue
    }
    plans.push({ kind: 'prefixed', prefix: '', segIdx: segments.length })
    segments.push(line)
  }

  const { values, provider } = await translateSegments(segments, from, to)
  const rebuilt = plans.map((plan) => {
    if (plan.kind === 'raw') return plan.raw
    if (plan.kind === 'image') return `![${values[plan.segIdx] || ''}](${plan.url})`
    if (plan.kind === 'table') return `| ${plan.cellIndices.map((idx) => values[idx] ?? '').join(' | ')} |`
    return `${plan.prefix}${values[plan.segIdx] ?? ''}`
  })
  return { text: rebuilt.join('\n'), provider }
}

Deno.serve(async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { status: 200, headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonRes({ ok: false, error: 'Method not allowed.' }, 405)
  }

  const authHeader = req.headers.get('authorization') || ''
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!tokenMatch?.[1]) {
    return jsonRes({ ok: false, error: 'Admin authentication required.' }, 401)
  }
  const token = tokenMatch[1].trim()

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonRes({ ok: false, error: 'Supabase environment unavailable.' }, 503)
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const { data: userData, error: userErr } = await supabase.auth.getUser(token)
  if (userErr || !userData?.user) {
    return jsonRes({ ok: false, error: 'Invalid or expired admin session.' }, 401)
  }

  const { data: isAdminRpc, error: rpcErr } = await supabase.rpc('is_admin')
  let authorized = !rpcErr && isAdminRpc === true
  if (!authorized) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('is_admin, role')
      .eq('id', userData.user.id)
      .maybeSingle()
    const p = prof as { is_admin?: boolean; role?: string } | null
    authorized = p?.is_admin === true || p?.role === 'admin'
  }
  if (!authorized) {
    return jsonRes({ ok: false, error: 'Administrator clearance required.' }, 403)
  }

  let body: TranslateRequestPayload
  try {
    body = (await req.json()) as TranslateRequestPayload
  } catch {
    return jsonRes({ ok: false, error: 'Invalid JSON payload.' }, 400)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const subtopic_tag = typeof body.subtopic_tag === 'string' ? body.subtopic_tag.trim() : ''
  const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
  const body_content = typeof body.body_content === 'string' ? body.body_content.trim() : ''
  const source_authority = typeof body.source_authority === 'string' ? body.source_authority.trim() : ''
  const checklist = Array.isArray(body.checklist)
    ? body.checklist.filter((c): c is string => typeof c === 'string').map((c) => c.trim()).filter(Boolean).slice(0, 40)
    : []
  const attachments = Array.isArray(body.attachments)
    ? body.attachments
        .filter((a): a is AttachmentInput => Boolean(a) && typeof a.id === 'string' && typeof a.label === 'string')
        .map((a) => ({ id: a.id.trim(), label: a.label.trim() }))
        .filter((a) => a.id && a.label)
        .slice(0, 20)
    : []

  if (!title && !body_content) {
    return jsonRes({ ok: false, error: 'Provide headline or body content to translate.' }, 400)
  }

  const totalChars =
    title.length + subtopic_tag.length + summary.length + body_content.length +
    source_authority.length + checklist.join('').length + attachments.map((a) => a.label).join('').length
  if (totalChars > MAX_TOTAL_CHARS) {
    return jsonRes({ ok: false, error: 'Content exceeds maximum translation length.' }, 413)
  }

  const sourceLang: LangCode = isLangCode(body.source_lang)
    ? body.source_lang
    : detectSourceLanguage(`${title}\n${summary}\n${body_content}`)

  const requestedTargets = Array.isArray(body.target_langs)
    ? body.target_langs.filter(isLangCode)
    : [...VALID_LANGS]
  const targetLangs = Array.from(new Set<LangCode>([sourceLang, ...requestedTargets]))

  const baseEntry: LocalizedEntry = {
    title,
    subtopic_tag,
    summary,
    body_content,
    source_authority,
    checklist,
  }
  const translations: Record<LangCode, LocalizedEntry> = {
    en: { ...baseEntry },
    sw: { ...baseEntry },
    es: { ...baseEntry },
  }
  const attachmentLabels: Record<string, Partial<Record<LangCode, string>>> = {}
  for (const att of attachments) {
    attachmentLabels[att.id] = { [sourceLang]: att.label }
  }

  let provider = 'identity'
  await Promise.all(
    targetLangs
      .filter((tl) => tl !== sourceLang)
      .map(async (targetLang) => {
        const metaInputs = [title, subtopic_tag, summary, source_authority, ...checklist, ...attachments.map((a) => a.label)]
        const [metaRes, bodyRes] = await Promise.all([
          translateSegments(metaInputs, sourceLang, targetLang),
          translateMarkdownBody(body_content, sourceLang, targetLang),
        ])
        if (metaRes.provider !== 'identity' && metaRes.provider !== 'fallback') provider = metaRes.provider
        else if (bodyRes.provider !== 'identity' && bodyRes.provider !== 'fallback') provider = bodyRes.provider

        const vals = metaRes.values
        const translatedChecklist = vals.slice(4, 4 + checklist.length).map((c, idx) => c.trim() || checklist[idx])
        const translatedAtts = vals.slice(4 + checklist.length)
        attachments.forEach((att, idx) => {
          attachmentLabels[att.id] = {
            ...(attachmentLabels[att.id] ?? {}),
            [targetLang]: translatedAtts[idx]?.trim() || att.label,
          }
        })
        translations[targetLang] = {
          title: vals[0]?.trim() || title,
          subtopic_tag: vals[1]?.trim() || subtopic_tag,
          summary: vals[2]?.trim() || summary,
          source_authority: vals[3]?.trim() || source_authority,
          body_content: bodyRes.text || body_content,
          checklist: translatedChecklist,
        }
      }),
  )

  return jsonRes({
    ok: true,
    source_lang: sourceLang,
    provider,
    translations,
    attachment_labels: attachmentLabels,
  })
})
