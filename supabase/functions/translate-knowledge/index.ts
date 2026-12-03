// Supabase Edge Function (Deno): translate-knowledge
// Supports:
//  1) Admin-authenticated translation between English (`en`) and Kiswahili (`sw`)
//  2) Public read-only localization (`mode: 'published'`) of published `knowledge_articles`
// Preserves Markdown formatting and Tanzanian mining terminology.

import { createClient } from 'https://esm.sh/@supabase/supabase-js@2'

type LangCode = 'en' | 'sw'

interface AttachmentInput {
  id: string
  label: string
}

interface TranslateRequestPayload {
  mode?: 'admin' | 'published'
  slug?: string
  target_lang?: LangCode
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

const VALID_LANGS: readonly LangCode[] = ['en', 'sw']
const MAX_TOTAL_CHARS = 45000
const TRANSLATE_TIMEOUT_MS = 7000
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,139}$/

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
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

function jsonRes(
  body: Record<string, unknown>,
  status = 200,
  cacheControl = 'no-store',
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...CORS_HEADERS,
      'Content-Type': 'application/json',
      'Cache-Control': cacheControl,
    },
  })
}

function isLangCode(v: unknown): v is LangCode {
  return v === 'en' || v === 'sw'
}

function detectSourceLanguage(sample: string): LangCode {
  const words = sample.toLowerCase().match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  const swWords = new Set([
    'na', 'kwa', 'ya', 'wa', 'za', 'la', 'katika', 'kwenye', 'au', 'ni', 'kama',
    'hadi', 'kutoka', 'kabla', 'baada', 'pamoja', 'kupitia', 'madini', 'leseni',
    'tume', 'uchimbaji', 'wachimbaji', 'sheria', 'kifungu', 'mrabaha', 'maombi',
    'serikali', 'nyaraka', 'mwongozo', 'taarifa', 'kampuni', 'fursa', 'huduma',
    'uthibitishaji', 'malipo', 'biashara', 'uzingatiaji', 'elimu', 'habari', 'sekta',
    'matangazo', 'nchini', 'raia', 'wamiliki', 'mfumo', 'ramani', 'kadasta', 'dhahabu',
  ])
  const enWords = new Set([
    'the', 'and', 'for', 'with', 'from', 'under', 'that', 'this', 'are', 'must',
    'before', 'after', 'through', 'mining', 'mineral', 'licence', 'license',
    'royalty', 'compliance', 'verification', 'application', 'guide', 'notice',
    'brief', 'sector', 'commission', 'statutory', 'renewal', 'company', 'citizen',
    'opportunities', 'services', 'gold', 'trade', 'education',
  ])

  let sw = 0
  let en = 0
  for (const w of words) {
    if (swWords.has(w)) sw += 1
    if (enWords.has(w)) en += 1
  }
  if (sw > en && sw >= 2) return 'sw'
  return 'en'
}

function protectTerms(input: string): { masked: string; tokens: string[] } {
  const tokens: string[] = []
  const push = (val: string): string => {
    const idx = tokens.length
    tokens.push(val)
    return `MCX${idx}X`
  }
  let masked = input.replace(/`[^`]+`/g, (m) => push(m))
  masked = masked.replace(/\]\((https?:\/\/[^\s)]+)\)/g, (_m, url: string) => `](${push(url)})`)
  for (const rx of PROTECTED_MINING_TERMS) {
    masked = masked.replace(rx, (m) => push(m))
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
  const out = new Array<string>(segments.length).fill('')
  const activeIdx: number[] = []
  segments.forEach((s, i) => {
    if (s.trim()) activeIdx.push(i)
    else out[i] = s
  })
  if (activeIdx.length === 0) return { values: out, provider: 'identity' }

  let provider = 'gtx'
  const SEP = '\nMCSEP99\n'
  const MAX_BATCH = 1400
  let cursor = 0

  while (cursor < activeIdx.length) {
    const batch: number[] = []
    let len = 0
    while (cursor < activeIdx.length) {
      const idx = activeIdx[cursor]
      const next = len + segments[idx].length + (batch.length > 0 ? SEP.length : 0)
      if (batch.length > 0 && next > MAX_BATCH) break
      batch.push(idx)
      len = next
      cursor += 1
      if (segments[idx].length >= MAX_BATCH) break
    }
    if (batch.length === 1) {
      const r = await translatePlainChunk(segments[batch[0]], from, to)
      out[batch[0]] = r.text
      if (r.provider !== 'identity') provider = r.provider
      continue
    }
    const r = await translatePlainChunk(batch.map((i) => segments[i]).join(SEP), from, to)
    if (r.provider !== 'identity') provider = r.provider
    const parts = r.text.split(/\s*MCSEP99\s*/i)
    if (parts.length === batch.length) {
      batch.forEach((idx, k) => {
        out[idx] = parts[k].trim()
      })
    } else {
      for (const idx of batch) {
        const s = await translatePlainChunk(segments[idx], from, to)
        out[idx] = s.text
        if (s.provider !== 'identity') provider = s.provider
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

  type Plan =
    | { kind: 'raw'; raw: string }
    | { kind: 'prefixed'; prefix: string; segIdx: number }
    | { kind: 'image'; url: string; segIdx: number }
    | { kind: 'table'; cells: number[] }

  const plans: Plan[] = []
  const segments: string[] = []

  for (const line of clean.split('\n')) {
    const t = line.trim()
    if (!t || /^(-{3,}|\*{3,}|_{3,})$/.test(t)) {
      plans.push({ kind: 'raw', raw: line })
      continue
    }
    const img = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(t)
    if (img) {
      if (!img[1].trim()) {
        plans.push({ kind: 'raw', raw: t })
      } else {
        plans.push({ kind: 'image', url: img[2], segIdx: segments.length })
        segments.push(img[1].trim())
      }
      continue
    }
    if (
      t.includes('|') &&
      t
        .replace(/^\||\|$/g, '')
        .split('|')
        .every((c) => /^:?-{2,}:?$/.test(c.trim()))
    ) {
      plans.push({ kind: 'raw', raw: line })
      continue
    }
    if (t.startsWith('|') && t.endsWith('|') && t.split('|').length >= 3) {
      const cells: number[] = []
      for (const c of t.slice(1, -1).split('|').map((x) => x.trim())) {
        cells.push(segments.length)
        segments.push(c)
      }
      plans.push({ kind: 'table', cells })
      continue
    }
    const pref = /^(\s*(?:#{1,3}\s+|>\s+|\d+\.\s+|[-*•]\s+))(.+)$/.exec(line)
    if (pref) {
      plans.push({ kind: 'prefixed', prefix: pref[1], segIdx: segments.length })
      segments.push(pref[2])
      continue
    }
    plans.push({ kind: 'prefixed', prefix: '', segIdx: segments.length })
    segments.push(line)
  }

  const { values, provider } = await translateSegments(segments, from, to)
  const rebuilt = plans.map((p) => {
    if (p.kind === 'raw') return p.raw
    if (p.kind === 'image') return `![${values[p.segIdx] || ''}](${p.url})`
    if (p.kind === 'table') return `| ${p.cells.map((i) => values[i] ?? '').join(' | ')} |`
    return `${p.prefix}${values[p.segIdx] ?? ''}`
  })
  return { text: rebuilt.join('\n'), provider }
}

async function translateEntry(
  base: LocalizedEntry,
  attachments: AttachmentInput[],
  sourceLang: LangCode,
  targetLang: LangCode,
): Promise<{
  entry: LocalizedEntry
  attachmentLabels: Record<string, string>
  provider: string
}> {
  if (sourceLang === targetLang) {
    const attMap: Record<string, string> = {}
    for (const att of attachments) attMap[att.id] = att.label
    return { entry: { ...base }, attachmentLabels: attMap, provider: 'identity' }
  }

  const metaInputs = [
    base.title,
    base.subtopic_tag,
    base.summary,
    base.source_authority,
    ...base.checklist,
    ...attachments.map((a) => a.label),
  ]

  const [metaRes, bodyRes] = await Promise.all([
    translateSegments(metaInputs, sourceLang, targetLang),
    translateMarkdownBody(base.body_content, sourceLang, targetLang),
  ])

  const provider =
    metaRes.provider !== 'identity' && metaRes.provider !== 'fallback'
      ? metaRes.provider
      : bodyRes.provider

  const vals = metaRes.values
  const translatedChecklist = vals
    .slice(4, 4 + base.checklist.length)
    .map((c, idx) => c.trim() || base.checklist[idx])

  const translatedAtts = vals.slice(4 + base.checklist.length)
  const attMap: Record<string, string> = {}
  attachments.forEach((att, idx) => {
    attMap[att.id] = translatedAtts[idx]?.trim() || att.label
  })

  return {
    entry: {
      title: vals[0]?.trim() || base.title,
      subtopic_tag: vals[1]?.trim() || base.subtopic_tag,
      summary: vals[2]?.trim() || base.summary,
      source_authority: vals[3]?.trim() || base.source_authority,
      body_content: bodyRes.text || base.body_content,
      checklist: translatedChecklist,
    },
    attachmentLabels: attMap,
    provider,
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === 'OPTIONS') {
    return new Response('ok', { headers: CORS_HEADERS })
  }
  if (req.method !== 'POST') {
    return jsonRes({ ok: false, error: 'Method not allowed.' }, 405)
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL') ?? ''
  const supabaseAnonKey = Deno.env.get('SUPABASE_ANON_KEY') ?? ''
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonRes({ ok: false, error: 'Supabase environment not configured.' }, 503)
  }

  let body: TranslateRequestPayload
  try {
    body = (await req.json()) as TranslateRequestPayload
  } catch {
    return jsonRes({ ok: false, error: 'Invalid JSON payload.' }, 400)
  }

  // Public read-only localization mode for already-published Knowledge articles (EN <-> SW)
  if (body.mode === 'published') {
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : ''
    if (!SLUG_RE.test(slug)) {
      return jsonRes({ ok: false, error: 'Invalid article slug.' }, 400)
    }
    const targetLang: LangCode = isLangCode(body.target_lang) ? body.target_lang : 'sw'
    const publicClient = createClient(supabaseUrl, supabaseAnonKey, {
      auth: { persistSession: false, autoRefreshToken: false },
    })

    const { data, error } = await publicClient
      .from('knowledge_articles')
      .select(
        'slug, title, subtopic_tag, summary, body_content, content_sections, checklist, source_authority, attachments, translations',
      )
      .eq('slug', slug)
      .eq('status', 'published')
      .maybeSingle()

    if (error || !data) {
      return jsonRes({ ok: false, error: 'Published article not found.' }, 404)
    }

    const row = data as Record<string, unknown>
    const rawAttachments = Array.isArray(row.attachments) ? row.attachments : []
    const attachments: AttachmentInput[] = []
    for (let i = 0; i < rawAttachments.length; i++) {
      const a = rawAttachments[i]
      if (!a || typeof a !== 'object') continue
      const rec = a as Record<string, unknown>
      const id = typeof rec.id === 'string' && rec.id.trim() ? rec.id.trim() : `att-${i}`
      const label = typeof rec.label === 'string' ? rec.label.trim() : ''
      if (id && label) attachments.push({ id, label })
    }

    const baseEntry: LocalizedEntry = {
      title: typeof row.title === 'string' ? row.title.trim() : '',
      subtopic_tag: typeof row.subtopic_tag === 'string' ? row.subtopic_tag.trim() : '',
      summary: typeof row.summary === 'string' ? row.summary.trim() : '',
      body_content: typeof row.body_content === 'string' ? row.body_content.trim() : '',
      source_authority: typeof row.source_authority === 'string' ? row.source_authority.trim() : '',
      checklist: Array.isArray(row.checklist)
        ? row.checklist.filter((c): c is string => typeof c === 'string' && Boolean(c.trim())).map((c) => c.trim())
        : [],
    }

    const detectedSource = detectSourceLanguage(
      `${baseEntry.title}\n${baseEntry.summary}\n${baseEntry.body_content}`,
    )

    const { entry, attachmentLabels, provider } = await translateEntry(
      baseEntry,
      attachments,
      detectedSource,
      targetLang,
    )

    return jsonRes(
      {
        ok: provider !== 'fallback',
        slug,
        source_lang: detectedSource,
        target_lang: targetLang,
        provider,
        translation: entry,
        attachment_labels: attachmentLabels,
      },
      200,
      provider !== 'fallback' ? 'public, max-age=3600, s-maxage=86400' : 'no-store',
    )
  }

  // Admin Composer mode: strictly requires Admin JWT + is_admin()
  const authHeader = req.headers.get('authorization') ?? ''
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!tokenMatch?.[1]) {
    return jsonRes({ ok: false, error: 'Admin authentication required.' }, 401)
  }
  const token = tokenMatch[1].trim()

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${token}` } },
  })

  const { data: userData, error: userErr } = await supabase.auth.getUser(token)
  if (userErr || !userData?.user) {
    return jsonRes({ ok: false, error: 'Invalid or expired admin session.' }, 401)
  }

  const { data: isAdminRpc } = await supabase.rpc('is_admin')
  let isAdmin = isAdminRpc === true
  if (!isAdmin) {
    const { data: prof } = await supabase
      .from('profiles')
      .select('is_admin, role')
      .eq('id', userData.user.id)
      .maybeSingle()
    const p = prof as { is_admin?: boolean; role?: string } | null
    isAdmin = p?.is_admin === true || p?.role === 'admin'
  }
  if (!isAdmin) {
    return jsonRes({ ok: false, error: 'Administrator clearance required.' }, 403)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const subtopic_tag = typeof body.subtopic_tag === 'string' ? body.subtopic_tag.trim() : ''
  const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
  const body_content = typeof body.body_content === 'string' ? body.body_content.trim() : ''
  const source_authority =
    typeof body.source_authority === 'string' ? body.source_authority.trim() : ''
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
    title.length +
    subtopic_tag.length +
    summary.length +
    body_content.length +
    source_authority.length +
    checklist.join('').length +
    attachments.map((a) => a.label).join('').length
  if (totalChars > MAX_TOTAL_CHARS) {
    return jsonRes({ ok: false, error: 'Content exceeds maximum translation length.' }, 413)
  }

  const sourceLang: LangCode = isLangCode(body.source_lang)
    ? body.source_lang
    : detectSourceLanguage(`${title}\n${summary}\n${body_content}`)

  const targets = Array.from(
    new Set<LangCode>([
      sourceLang,
      ...(Array.isArray(body.target_langs) ? body.target_langs.filter(isLangCode) : [...VALID_LANGS]),
    ]),
  )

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
  }
  const attachmentLabels: Record<string, Partial<Record<LangCode, string>>> = {}
  attachments.forEach((a) => {
    attachmentLabels[a.id] = { [sourceLang]: a.label }
  })

  let provider = 'identity'
  await Promise.all(
    targets
      .filter((tl) => tl !== sourceLang)
      .map(async (targetLang) => {
        const res = await translateEntry(baseEntry, attachments, sourceLang, targetLang)
        if (res.provider !== 'identity' && res.provider !== 'fallback') {
          provider = res.provider
        }
        translations[targetLang] = res.entry
        attachments.forEach((att) => {
          attachmentLabels[att.id] = {
            ...(attachmentLabels[att.id] ?? {}),
            [targetLang]: res.attachmentLabels[att.id] || att.label,
          }
        })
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
