import { createClient } from '@supabase/supabase-js'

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
  'Access-Control-Allow-Headers': 'authorization, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Cache-Control': 'no-store',
}

/**
 * Tanzanian mining statutory acronyms, institutions, portals, and product terms
 * that must never be mangled or mistranslated across English, Kiswahili, and Español.
 */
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

/**
 * Accurate heuristic language detector tuned for Tanzanian mining / Swahili / Spanish / English prose.
 */
function detectSourceLanguage(sample: string): LangCode {
  const clean = sample.toLowerCase()
  const words = clean.match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  const swWords = new Set([
    'na',
    'kwa',
    'ya',
    'wa',
    'za',
    'la',
    'katika',
    'kwenye',
    'au',
    'ni',
    'kama',
    'hadi',
    'kutoka',
    'kabla',
    'baada',
    'pamoja',
    'kupitia',
    'madini',
    'leseni',
    'tume',
    'uchimbaji',
    'wachimbaji',
    'mchimbaji',
    'sheria',
    'kifungu',
    'mrabaha',
    'maombi',
    'serikali',
    'nyaraka',
    'mwongozo',
    'taarifa',
    'mkoa',
    'wilaya',
    'kampuni',
    'fursa',
    'huduma',
    'uthibitishaji',
    'malipo',
    'pango',
    'biashara',
    'uzingatiaji',
    'elimu',
    'habari',
    'sekta',
    'matangazo',
    'nchini',
    'tanzania',
    'raia',
    'wamiliki',
    'mmiliki',
    'mfumo',
    'ramani',
    'kadasta',
    'bei',
    'elekezi',
    'dhahabu',
    'vito',
  ])

  const esWords = new Set([
    'el',
    'la',
    'los',
    'las',
    'de',
    'del',
    'para',
    'con',
    'por',
    'una',
    'uno',
    'que',
    'como',
    'sobre',
    'entre',
    'desde',
    'hasta',
    'minería',
    'mineria',
    'minero',
    'mineros',
    'licencia',
    'licencias',
    'cumplimiento',
    'regalías',
    'regalias',
    'guía',
    'guia',
    'noticias',
    'aviso',
    'avisos',
    'solicitud',
    'verificación',
    'verificacion',
    'documentos',
    'derechos',
    'oro',
    'comercio',
    'educación',
    'educacion',
    'empresa',
    'empresas',
    'ley',
    'mercado',
    'pagos',
    'renovación',
    'renovacion',
  ])

  const enWords = new Set([
    'the',
    'and',
    'for',
    'with',
    'from',
    'under',
    'that',
    'this',
    'are',
    'must',
    'before',
    'after',
    'through',
    'mining',
    'mineral',
    'minerals',
    'licence',
    'license',
    'licences',
    'licenses',
    'royalty',
    'royalties',
    'compliance',
    'verification',
    'application',
    'applications',
    'guide',
    'notice',
    'brief',
    'sector',
    'commission',
    'statutory',
    'renewal',
    'company',
    'citizen',
    'opportunities',
    'services',
    'gold',
    'trade',
    'education',
  ])

  let swScore = 0
  let esScore = 0
  let enScore = 0

  for (const w of words) {
    if (swWords.has(w)) swScore += 1
    if (esWords.has(w)) esScore += 1
    if (enWords.has(w)) enScore += 1
  }

  // Spanish punctuation & accented character boost
  if (/[ñáéíóúü¿¡]/i.test(sample)) {
    esScore += 3
  }

  if (swScore > enScore && swScore >= esScore && swScore >= 2) return 'sw'
  if (esScore > enScore && esScore > swScore && esScore >= 2) return 'es'
  return 'en'
}

/**
 * Protects inline code, Markdown links/URLs, and Tanzanian mining terminology
 * with alphanumeric tokens that machine translators keep intact.
 */
function protectTerms(input: string): {
  masked: string
  tokens: string[]
} {
  const tokens: string[] = []
  const pushToken = (val: string): string => {
    const idx = tokens.length
    tokens.push(val)
    return `MCX${idx}X`
  }

  let masked = input
  // 1. Protect inline code spans `...`
  masked = masked.replace(/`[^`]+`/g, (m) => pushToken(m))
  // 2. Protect URL destination inside Markdown links [label](https://...) so label translates while URL stays exact
  masked = masked.replace(/\]\((https?:\/\/[^\s)]+)\)/g, (_m, url: string) => {
    return `](${pushToken(url)})`
  })
  // 3. Protect standalone URLs and Tanzanian mining domain terminology
  for (const rx of PROTECTED_MINING_TERMS) {
    masked = masked.replace(rx, (m) => pushToken(m))
  }

  return { masked, tokens }
}

function restoreTerms(translated: string, tokens: string[]): string {
  return translated.replace(/MCX\s*(\d+)\s*X/gi, (match, numStr: string) => {
    const idx = Number(numStr)
    return Number.isInteger(idx) && idx >= 0 && idx < tokens.length
      ? tokens[idx]
      : match
  })
}

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs = TRANSLATE_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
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
  const trimmed = text.trim()
  if (!trimmed || from === to) return { text, provider: 'identity' }

  const { masked, tokens } = protectTerms(text)

  // Primary free reliable endpoint (server-side, zero CORS/CSP issues)
  try {
    const gtxUrl = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t&q=${encodeURIComponent(masked)}`
    const res = await fetchWithTimeout(gtxUrl, {
      method: 'GET',
      headers: { Accept: 'application/json' },
    })
    if (res.ok) {
      const data = (await res.json()) as unknown
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = (data[0] as Array<[string | null]>)
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
        if (joined.trim()) {
          return { text: restoreTerms(joined, tokens), provider: 'gtx' }
        }
      }
    }
  } catch {
    // fall through to backup provider
  }

  // Secondary backup endpoint (MyMemory) for short/medium segments
  if (masked.length <= 480) {
    try {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(masked)}&langpair=${encodeURIComponent(`${from}|${to}`)}`
      const res = await fetchWithTimeout(mmUrl, {
        method: 'GET',
        headers: { Accept: 'application/json' },
      })
      if (res.ok) {
        const data = (await res.json()) as {
          responseData?: { translatedText?: string }
        }
        const out = data?.responseData?.translatedText
        if (typeof out === 'string' && out.trim()) {
          return { text: restoreTerms(out, tokens), provider: 'mymemory' }
        }
      }
    } catch {
      // fall through
    }
  }

  return { text, provider: 'fallback' }
}

/**
 * Translates an array of text segments in batches while preserving order and Markdown line structure.
 */
async function translateSegments(
  segments: string[],
  from: LangCode,
  to: LangCode,
): Promise<{ values: string[]; provider: string }> {
  if (from === to || segments.length === 0) {
    return { values: [...segments], provider: 'identity' }
  }

  const out: string[] = new Array(segments.length).fill('')
  const nonEmptyIndices: number[] = []
  for (let i = 0; i < segments.length; i++) {
    if (segments[i].trim()) {
      nonEmptyIndices.push(i)
    } else {
      out[i] = segments[i]
    }
  }

  if (nonEmptyIndices.length === 0) {
    return { values: out, provider: 'identity' }
  }

  let usedProvider = 'gtx'
  const SEP = '\nMCSEP99\n'
  const MAX_BATCH_CHARS = 1400

  let cursor = 0
  while (cursor < nonEmptyIndices.length) {
    const batchIdx: number[] = []
    let batchLen = 0

    while (cursor < nonEmptyIndices.length) {
      const idx = nonEmptyIndices[cursor]
      const seg = segments[idx]
      const nextLen = batchLen + seg.length + (batchIdx.length > 0 ? SEP.length : 0)
      if (batchIdx.length > 0 && nextLen > MAX_BATCH_CHARS) break
      batchIdx.push(idx)
      batchLen = nextLen
      cursor += 1
      if (seg.length >= MAX_BATCH_CHARS) break
    }

    if (batchIdx.length === 1) {
      const idx = batchIdx[0]
      const res = await translatePlainChunk(segments[idx], from, to)
      out[idx] = res.text
      if (res.provider !== 'identity') usedProvider = res.provider
      continue
    }

    const joined = batchIdx.map((i) => segments[i]).join(SEP)
    const batchRes = await translatePlainChunk(joined, from, to)
    if (batchRes.provider !== 'identity') usedProvider = batchRes.provider
    const splitParts = batchRes.text.split(/\s*MCSEP99\s*/i)

    if (splitParts.length === batchIdx.length) {
      for (let k = 0; k < batchIdx.length; k++) {
        out[batchIdx[k]] = splitParts[k].trim()
      }
    } else {
      // Safe per-segment fallback if separator count shifted
      for (const idx of batchIdx) {
        const single = await translatePlainChunk(segments[idx], from, to)
        out[idx] = single.text
        if (single.provider !== 'identity') usedProvider = single.provider
      }
    }
  }

  return { values: out, provider: usedProvider }
}

/**
 * Translates freeform Markdown while keeping headings, lists, blockquotes, tables,
 * horizontal rules, and standalone inline image URLs 100% structurally intact.
 */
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

    // Standalone Markdown image: ![caption](https://...)
    const imgMatch = /^!\[([^\]]*)\]\((https?:\/\/[^\s)]+)\)$/.exec(trimmed)
    if (imgMatch) {
      const caption = imgMatch[1].trim()
      if (!caption) {
        plans.push({ kind: 'raw', raw: trimmed })
      } else {
        const segIdx = segments.length
        segments.push(caption)
        plans.push({ kind: 'image', url: imgMatch[2], segIdx })
      }
      continue
    }

    // Markdown table separator row (| --- | --- |)
    if (
      trimmed.includes('|') &&
      trimmed
        .replace(/^\||\|$/g, '')
        .split('|')
        .every((c) => /^:?-{2,}:?$/.test(c.trim()))
    ) {
      plans.push({ kind: 'raw', raw: line })
      continue
    }

    // Markdown table row (| Cell A | Cell B |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.split('|').length >= 3) {
      const cells = trimmed
        .slice(1, -1)
        .split('|')
        .map((c) => c.trim())
      const cellIndices: number[] = []
      for (const cell of cells) {
        cellIndices.push(segments.length)
        segments.push(cell)
      }
      plans.push({ kind: 'table', cellIndices })
      continue
    }

    // Prefixed block line (headings, blockquotes, ordered/unordered lists)
    const prefixMatch = /^(\s*(?:#{1,3}\s+|>\s+|\d+\.\s+|[-*•]\s+))(.+)$/.exec(line)
    if (prefixMatch) {
      const segIdx = segments.length
      segments.push(prefixMatch[2])
      plans.push({ kind: 'prefixed', prefix: prefixMatch[1], segIdx })
      continue
    }

    const segIdx = segments.length
    segments.push(line)
    plans.push({ kind: 'prefixed', prefix: '', segIdx })
  }

  const { values, provider } = await translateSegments(segments, from, to)

  const rebuilt = plans.map((plan) => {
    if (plan.kind === 'raw') return plan.raw
    if (plan.kind === 'image') return `![${values[plan.segIdx] || ''}](${plan.url})`
    if (plan.kind === 'table') {
      return `| ${plan.cellIndices.map((idx) => values[idx] ?? '').join(' | ')} |`
    }
    return `${plan.prefix}${values[plan.segIdx] ?? ''}`
  })

  return { text: rebuilt.join('\n'), provider }
}

async function verifyAdminCaller(req: Request): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!match?.[1]) {
    return { ok: false, status: 401, error: 'Admin authentication required.' }
  }
  const token = match[1].trim()

  const env = (
    globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> }
    }
  ).process?.env

  const supabaseUrl =
    env?.SUPABASE_URL ||
    env?.VITE_SUPABASE_URL ||
    'https://iapqpsxodlhvhdfsftqi.supabase.co'
  const supabaseAnonKey =
    env?.SUPABASE_ANON_KEY || env?.VITE_SUPABASE_ANON_KEY || ''

  if (!supabaseUrl || !supabaseAnonKey) {
    return { ok: false, status: 503, error: 'Supabase verification environment is not configured.' }
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
  })

  const { data: userData, error: userErr } = await supabase.auth.getUser(token)
  if (userErr || !userData?.user) {
    return { ok: false, status: 401, error: 'Invalid or expired admin session.' }
  }

  const { data: isAdminRpc, error: rpcErr } = await supabase.rpc('is_admin')
  if (!rpcErr && isAdminRpc === true) {
    return { ok: true }
  }

  // Fallback check against profiles row under caller JWT
  const { data: profileRow } = await supabase
    .from('profiles')
    .select('is_admin, role')
    .eq('id', userData.user.id)
    .maybeSingle()

  const p = profileRow as { is_admin?: boolean; role?: string } | null
  if (p?.is_admin === true || p?.role === 'admin') {
    return { ok: true }
  }

  return { ok: false, status: 403, error: 'Administrator clearance required.' }
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(request: Request): Promise<Response> {
  const authCheck = await verifyAdminCaller(request)
  if (!authCheck.ok) {
    return jsonRes({ ok: false, error: authCheck.error }, authCheck.status)
  }

  let body: TranslateRequestPayload
  try {
    body = (await request.json()) as TranslateRequestPayload
  } catch {
    return jsonRes({ ok: false, error: 'Invalid JSON payload.' }, 400)
  }

  const title = typeof body.title === 'string' ? body.title.trim() : ''
  const subtopic_tag = typeof body.subtopic_tag === 'string' ? body.subtopic_tag.trim() : ''
  const summary = typeof body.summary === 'string' ? body.summary.trim() : ''
  const body_content = typeof body.body_content === 'string' ? body.body_content.trim() : ''
  const source_authority =
    typeof body.source_authority === 'string' ? body.source_authority.trim() : ''
  const checklist = Array.isArray(body.checklist)
    ? body.checklist
        .filter((c): c is string => typeof c === 'string')
        .map((c) => c.trim())
        .filter(Boolean)
        .slice(0, 40)
    : []
  const attachments = Array.isArray(body.attachments)
    ? body.attachments
        .filter(
          (a): a is AttachmentInput =>
            Boolean(a) && typeof a.id === 'string' && typeof a.label === 'string',
        )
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
        const metaInputs = [
          title,
          subtopic_tag,
          summary,
          source_authority,
          ...checklist,
          ...attachments.map((a) => a.label),
        ]

        const [metaRes, bodyRes] = await Promise.all([
          translateSegments(metaInputs, sourceLang, targetLang),
          translateMarkdownBody(body_content, sourceLang, targetLang),
        ])

        if (metaRes.provider !== 'identity' && metaRes.provider !== 'fallback') {
          provider = metaRes.provider
        } else if (bodyRes.provider !== 'identity' && bodyRes.provider !== 'fallback') {
          provider = bodyRes.provider
        }

        const vals = metaRes.values
        const translatedChecklist = vals
          .slice(4, 4 + checklist.length)
          .map((c, idx) => c.trim() || checklist[idx])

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
}
