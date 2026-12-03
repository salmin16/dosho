import { createClient } from '@supabase/supabase-js'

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
const TRANSLATE_TIMEOUT_MS = 8500
const SLUG_RE = /^[a-z0-9][a-z0-9-]{1,139}$/
const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36'

const CORS_HEADERS: Record<string, string> = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

/**
 * Tanzanian mining statutory acronyms, institutions, portals, and product terms
 * that must never be mangled or mistranslated between English and Kiswahili.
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

const SW_WORDS = new Set([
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
  'uwekezaji',
  'mkakati',
  'muhimu',
  'yaendelea',
  'inaendelea',
  'kuvutia',
  'wawekezaji',
  'mwekezaji',
  'wizara',
  'waziri',
  'mpango',
  'mipango',
  'utafiti',
  'uzalishaji',
  'usafishaji',
  'uchenjuaji',
  'usajili',
  'uhuishaji',
  'uhakiki',
  'soko',
  'masoko',
  'kodi',
  'ada',
  'mkataba',
  'mikataba',
  'ubia',
  'miradi',
  'mradi',
  'eneo',
  'maeneo',
  'kibali',
  'vibali',
  'cheti',
  'vyeti',
  'kazi',
  'ajira',
  'mafunzo',
  'chuo',
  'vyuo',
  'wanafunzi',
  'maendeleo',
  'uchumi',
  'kujenga',
  'kuongeza',
  'thamani',
  'ndani',
  'nje',
  'mpya',
  'hii',
  'hizi',
  'hiyo',
  'yake',
  'wake',
  'zaidi',
  'sasa',
  'pia',
  'ili',
  'ambayo',
  'ambao',
  'ambapo',
  'lakini',
  'wakati',
  'kuhusu',
  'dhidi',
  'chini',
  'juu',
  'kati',
  'kubwa',
  'ndogo',
  'wote',
  'yote',
  'kila',
  'bila',
  'hapa',
  'kwamba',
  'hivyo',
  'baadhi',
  'miongoni',
  'kutokana',
  'kupata',
  'kufanya',
  'kuwa',
  'kuweza',
  'lazima',
  'inapaswa',
  'inahitaji',
  'inatoa',
  'imekuwa',
  'yamekuwa',
  'zimekuwa',
])

const EN_WORDS = new Set([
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
  'into',
  'over',
  'their',
  'which',
  'about',
  'continues',
  'attract',
  'investment',
  'strategic',
  'critical',
  'important',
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
  'ministry',
  'government',
  'investors',
  'projects',
  'production',
  'processing',
  'export',
])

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

function readSupabaseServerEnv(req: Request): { url: string; anonKey: string } {
  const env = (
    globalThis as unknown as {
      process?: { env?: Record<string, string | undefined> }
    }
  ).process?.env

  // Project URL is always locked to trusted MineConnect Supabase environment (never caller-supplied)
  const url = (
    env?.SUPABASE_URL ||
    env?.VITE_SUPABASE_URL ||
    env?.NEXT_PUBLIC_SUPABASE_URL ||
    'https://iapqpsxodlhvhdfsftqi.supabase.co'
  ).trim()

  const envKey = (
    env?.SUPABASE_ANON_KEY ||
    env?.VITE_SUPABASE_ANON_KEY ||
    env?.NEXT_PUBLIC_SUPABASE_ANON_KEY ||
    ''
  ).trim()

  // Fallback to public `apikey` header only if runtime env omitted build-scoped VITE_SUPABASE_ANON_KEY.
  // Supabase itself rejects any invalid key against the locked project URL above.
  const headerKey = (req.headers.get('apikey') || '').trim()
  const anonKey = envKey || (headerKey.length >= 20 && headerKey.length <= 512 ? headerKey : '')

  return { url, anonKey }
}

/**
 * Heuristic language detector tuned for Tanzanian mining English vs Kiswahili.
 * Strips shared proper nouns (`Tume ya Madini`, `Masoko ya Madini`) before scoring
 * so English articles mentioning Tanzanian institutions are never misclassified as Swahili.
 */
function detectSourceLanguage(sample: string): LangCode {
  const stripped = sample
    .replace(/https?:\/\/[^\s)]+/gi, ' ')
    .replace(/\b(?:tume ya madini|masoko ya madini|local content)\b/gi, ' ')
    .toLowerCase()
  const words = stripped.match(/\b[\p{L}]+\b/gu) ?? []
  if (words.length === 0) return 'en'

  let swScore = 0
  let enScore = 0

  for (const w of words) {
    if (SW_WORDS.has(w)) swScore += 1
    if (EN_WORDS.has(w)) enScore += 1
  }

  if (swScore > enScore && (swScore >= 2 || (words.length <= 8 && swScore >= 1))) {
    return 'sw'
  }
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
  masked = masked.replace(/`[^`]+`/g, (m) => pushToken(m))
  masked = masked.replace(/\]\((https?:\/\/[^\s)]+)\)/g, (_m, url: string) => {
    return `](${pushToken(url)})`
  })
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

function splitForMyMemory(text: string, maxLen = 440): string[] {
  if (text.length <= maxLen) return [text]
  const sentences = text.split(/(?<=[.!?\n])\s+/)
  const chunks: string[] = []
  let current = ''
  for (const s of sentences) {
    if (!s) continue
    if (current && current.length + s.length + 1 > maxLen) {
      chunks.push(current)
      current = s
    } else if (s.length > maxLen) {
      if (current) {
        chunks.push(current)
        current = ''
      }
      for (let i = 0; i < s.length; i += maxLen) {
        chunks.push(s.slice(i, i + maxLen))
      }
    } else {
      current = current ? `${current} ${s}` : s
    }
  }
  if (current) chunks.push(current)
  return chunks
}

function looksUnchangedEcho(originalMasked: string, translatedMasked: string): boolean {
  const origAlpha = originalMasked.replace(/MCX\d+X/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase()
  if (origAlpha.length < 24) return false
  const trAlpha = translatedMasked.replace(/MCX\s*\d+\s*X/gi, '').replace(/[^a-zA-Z]/g, '').toLowerCase()
  return origAlpha === trAlpha
}

async function translatePlainChunk(
  text: string,
  from: LangCode,
  to: LangCode,
): Promise<{ text: string; provider: string }> {
  const trimmed = text.trim()
  if (!trimmed || from === to) return { text, provider: 'identity' }

  const { masked, tokens } = protectTerms(text)

  // Provider 1: Google Translate GTX via POST form-encoded (supports long chunks cleanly)
  try {
    const gtxEndpoint = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}&dt=t`
    const bodyParams = new URLSearchParams({ q: masked })
    const res = await fetchWithTimeout(gtxEndpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': BROWSER_UA,
      },
      body: bodyParams.toString(),
    })
    if (res.ok) {
      const data = (await res.json()) as unknown
      if (Array.isArray(data) && Array.isArray(data[0])) {
        const joined = (data[0] as Array<[string | null]>)
          .map((seg) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
          .join('')
        if (joined.trim() && !looksUnchangedEcho(masked, joined)) {
          return { text: restoreTerms(joined, tokens), provider: 'gtx' }
        }
      }
    }
  } catch {
    // fall through to provider 2
  }

  // Provider 2: Google Chrome-ext endpoint (`clients5.google.com`)
  try {
    const c5Endpoint = `https://clients5.google.com/translate_a/t?client=dict-chrome-ex&sl=${encodeURIComponent(from)}&tl=${encodeURIComponent(to)}`
    const res = await fetchWithTimeout(c5Endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/x-www-form-urlencoded;charset=UTF-8',
        Accept: 'application/json',
        'User-Agent': BROWSER_UA,
      },
      body: new URLSearchParams({ q: masked }).toString(),
    })
    if (res.ok) {
      const data = (await res.json()) as unknown
      let joined = ''
      if (Array.isArray(data)) {
        if (typeof data[0] === 'string') {
          joined = data[0]
        } else if (Array.isArray(data[0]) && typeof data[0][0] === 'string') {
          joined = data[0][0]
        }
      }
      if (joined.trim() && !looksUnchangedEcho(masked, joined)) {
        return { text: restoreTerms(joined, tokens), provider: 'clients5' }
      }
    }
  } catch {
    // fall through to provider 3
  }

  // Provider 3: MyMemory with automatic sentence chunking (supports arbitrarily long prose)
  try {
    const chunks = splitForMyMemory(masked, 440)
    const translatedChunks: string[] = []
    let allOk = true
    for (const chunk of chunks) {
      const mmUrl = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(chunk)}&langpair=${encodeURIComponent(`${from}|${to}`)}`
      const res = await fetchWithTimeout(mmUrl, {
        method: 'GET',
        headers: { Accept: 'application/json', 'User-Agent': BROWSER_UA },
      })
      if (!res.ok) {
        allOk = false
        break
      }
      const data = (await res.json()) as {
        responseStatus?: number
        responseData?: { translatedText?: string }
      }
      const out = data?.responseData?.translatedText
      if (
        typeof out === 'string' &&
        out.trim() &&
        !/MYMEMORY WARNING/i.test(out)
      ) {
        translatedChunks.push(out)
      } else {
        allOk = false
        break
      }
    }
    if (allOk && translatedChunks.length === chunks.length) {
      const joined = translatedChunks.join(' ')
      if (joined.trim() && !looksUnchangedEcho(masked, joined)) {
        return { text: restoreTerms(joined, tokens), provider: 'mymemory' }
      }
    }
  } catch {
    // fall through
  }

  return { text, provider: 'fallback' }
}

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

  let usedProvider = 'fallback'
  const SEP = '\nMCSEP99\n'
  const MAX_BATCH_CHARS = 1000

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
      if (res.provider !== 'identity' && res.provider !== 'fallback') {
        usedProvider = res.provider
      }
      continue
    }

    const joined = batchIdx.map((i) => segments[i]).join(SEP)
    const batchRes = await translatePlainChunk(joined, from, to)
    if (batchRes.provider !== 'identity' && batchRes.provider !== 'fallback') {
      usedProvider = batchRes.provider
    }
    const splitParts = batchRes.text.split(/\s*MCSEP99\s*/i)

    if (batchRes.provider !== 'fallback' && splitParts.length === batchIdx.length) {
      for (let k = 0; k < batchIdx.length; k++) {
        out[batchIdx[k]] = splitParts[k].trim()
      }
    } else {
      for (const idx of batchIdx) {
        const single = await translatePlainChunk(segments[idx], from, to)
        out[idx] = single.text
        if (single.provider !== 'identity' && single.provider !== 'fallback') {
          usedProvider = single.provider
        }
      }
    }
  }

  return { values: out, provider: usedProvider }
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
    for (const att of attachments) {
      attMap[att.id] = att.label
    }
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

  const metaOk = metaRes.provider !== 'fallback'
  const bodyOk = !base.body_content.trim() || bodyRes.provider !== 'fallback'
  const provider =
    metaOk && bodyOk
      ? metaRes.provider !== 'identity'
        ? metaRes.provider
        : bodyRes.provider
      : 'fallback'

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

async function verifyAdminCaller(
  req: Request,
): Promise<{ ok: true } | { ok: false; status: number; error: string }> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || ''
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!match?.[1]) {
    return { ok: false, status: 401, error: 'Admin authentication required.' }
  }
  const token = match[1].trim()

  const { url: supabaseUrl, anonKey: supabaseAnonKey } = readSupabaseServerEnv(req)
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

function readLocalizedFromJsonb(
  tr: Record<string, unknown> | undefined,
  fallback: LocalizedEntry,
): LocalizedEntry | null {
  if (!tr) return null
  const title = typeof tr.title === 'string' ? tr.title.trim() : ''
  const body = typeof tr.body_content === 'string' ? tr.body_content.trim() : ''
  if (!title && !body) return null
  return {
    title: title || fallback.title,
    subtopic_tag:
      typeof tr.subtopic_tag === 'string' && tr.subtopic_tag.trim()
        ? tr.subtopic_tag.trim()
        : fallback.subtopic_tag,
    summary:
      typeof tr.summary === 'string' && tr.summary.trim()
        ? tr.summary.trim()
        : fallback.summary,
    body_content: body || fallback.body_content,
    source_authority:
      typeof tr.source_authority === 'string' && tr.source_authority.trim()
        ? tr.source_authority.trim()
        : fallback.source_authority,
    checklist: Array.isArray(tr.checklist)
      ? tr.checklist
          .filter((c): c is string => typeof c === 'string' && Boolean(c.trim()))
          .map((c) => c.trim())
      : fallback.checklist,
  }
}

/**
 * Authenticated read-only localization mode for already-published `knowledge_articles`
 * missing accurate `en` or `sw` translations in Postgres.
 * Requires a verified Supabase member JWT (Free Explorer, Operator Pro, Institutional, or Admin)
 * and queries `knowledge_articles` under that member's authenticated RLS context.
 */
async function handlePublishedArticleLocalization(
  req: Request,
  slugRaw: string,
  targetLang: LangCode,
): Promise<Response> {
  const authHeader = req.headers.get('authorization') || req.headers.get('Authorization') || ''
  const tokenMatch = /^Bearer\s+(.+)$/i.exec(authHeader.trim())
  if (!tokenMatch?.[1]) {
    return jsonRes({ ok: false, error: 'Member sign-in required to access Knowledge Desk.' }, 401)
  }
  const token = tokenMatch[1].trim()

  const slug = slugRaw.trim().toLowerCase()
  if (!SLUG_RE.test(slug)) {
    return jsonRes({ ok: false, error: 'Invalid article slug.' }, 400)
  }

  const { url: supabaseUrl, anonKey: supabaseAnonKey } = readSupabaseServerEnv(req)
  if (!supabaseUrl || !supabaseAnonKey) {
    return jsonRes({ ok: false, error: 'Supabase environment not configured.' }, 503)
  }

  const supabase = createClient(supabaseUrl, supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: { Authorization: `Bearer ${token}` },
    },
  })

  const { data: userData, error: userErr } = await supabase.auth.getUser(token)
  if (userErr || !userData?.user) {
    return jsonRes({ ok: false, error: 'Invalid or expired member session.' }, 401)
  }

  const { data, error } = await supabase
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
  const existingTranslations =
    row.translations && typeof row.translations === 'object' && !Array.isArray(row.translations)
      ? (row.translations as Record<string, Record<string, unknown>>)
      : {}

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

  const legacySectionsBody = Array.isArray(row.content_sections)
    ? (row.content_sections as Array<Record<string, unknown>>)
        .map((s) => {
          const parts: string[] = []
          if (typeof s.heading === 'string' && s.heading.trim()) parts.push(`## ${s.heading.trim()}`)
          if (typeof s.body === 'string' && s.body.trim()) parts.push(s.body.trim())
          if (Array.isArray(s.steps)) {
            const steps = s.steps.filter((st): st is string => typeof st === 'string' && Boolean(st.trim()))
            if (steps.length > 0) parts.push(steps.map((st, idx) => `${idx + 1}. ${st.trim()}`).join('\n'))
          }
          if (typeof s.callout === 'string' && s.callout.trim()) parts.push(`> ${s.callout.trim()}`)
          return parts.join('\n\n')
        })
        .filter(Boolean)
        .join('\n\n')
    : ''

  const baseEntry: LocalizedEntry = {
    title: typeof row.title === 'string' ? row.title.trim() : '',
    subtopic_tag: typeof row.subtopic_tag === 'string' ? row.subtopic_tag.trim() : '',
    summary: typeof row.summary === 'string' ? row.summary.trim() : '',
    body_content:
      (typeof row.body_content === 'string' && row.body_content.trim()) || legacySectionsBody,
    source_authority: typeof row.source_authority === 'string' ? row.source_authority.trim() : '',
    checklist: Array.isArray(row.checklist)
      ? row.checklist.filter((c): c is string => typeof c === 'string' && Boolean(c.trim())).map((c) => c.trim())
      : [],
  }

  // Only treat an existing stored translation as valid if its detected language actually matches `targetLang`!
  const storedTarget = readLocalizedFromJsonb(existingTranslations[targetLang], baseEntry)
  if (
    storedTarget &&
    detectSourceLanguage(`${storedTarget.title}\n${storedTarget.summary}\n${storedTarget.body_content}`) ===
      targetLang
  ) {
    const attLabels: Record<string, string> = {}
    for (const a of rawAttachments) {
      if (!a || typeof a !== 'object') continue
      const rec = a as Record<string, unknown>
      const id = typeof rec.id === 'string' ? rec.id.trim() : ''
      const labels =
        rec.labels && typeof rec.labels === 'object'
          ? (rec.labels as Record<string, unknown>)
          : null
      const localized =
        labels && typeof labels[targetLang] === 'string' ? (labels[targetLang] as string).trim() : ''
      if (id && localized) attLabels[id] = localized
    }
    return jsonRes(
      {
        ok: true,
        slug,
        source_lang: targetLang,
        target_lang: targetLang,
        provider: 'stored',
        translation: storedTarget,
        attachment_labels: attLabels,
      },
      200,
      'private, no-store',
    )
  }

  // Pick the cleanest source entry in the opposite language (`sw` when translating to `en`, `en` when translating to `sw`)
  const oppositeLang: LangCode = targetLang === 'en' ? 'sw' : 'en'
  const oppositeStored = readLocalizedFromJsonb(existingTranslations[oppositeLang], baseEntry)
  const sourceEntry = oppositeStored || baseEntry
  const sourceLang: LangCode = oppositeLang

  const { entry, attachmentLabels, provider } = await translateEntry(
    sourceEntry,
    attachments,
    sourceLang,
    targetLang,
  )

  return jsonRes(
    {
      ok: provider !== 'fallback',
      slug,
      source_lang: sourceLang,
      target_lang: targetLang,
      provider,
      translation: entry,
      attachment_labels: attachmentLabels,
    },
    200,
    'private, no-store',
  )
}

export async function OPTIONS(): Promise<Response> {
  return new Response(null, { status: 204, headers: CORS_HEADERS })
}

export async function POST(request: Request): Promise<Response> {
  let body: TranslateRequestPayload
  try {
    body = (await request.json()) as TranslateRequestPayload
  } catch {
    return jsonRes({ ok: false, error: 'Invalid JSON payload.' }, 400)
  }

  if (body.mode === 'published') {
    const slug = typeof body.slug === 'string' ? body.slug : ''
    const targetLang: LangCode = isLangCode(body.target_lang) ? body.target_lang : 'sw'
    return await handlePublishedArticleLocalization(request, slug, targetLang)
  }

  const authCheck = await verifyAdminCaller(request)
  if (!authCheck.ok) {
    return jsonRes({ ok: false, error: authCheck.error }, authCheck.status)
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

  const translations: Partial<Record<LangCode, LocalizedEntry>> = {
    [sourceLang]: { ...baseEntry },
  }

  const attachmentLabels: Record<string, Partial<Record<LangCode, string>>> = {}
  for (const att of attachments) {
    attachmentLabels[att.id] = { [sourceLang]: att.label }
  }

  let provider = 'identity'
  let allTargetsTranslated = true

  await Promise.all(
    targetLangs
      .filter((tl) => tl !== sourceLang)
      .map(async (targetLang) => {
        const res = await translateEntry(baseEntry, attachments, sourceLang, targetLang)
        if (res.provider === 'fallback') {
          allTargetsTranslated = false
          return
        }
        if (res.provider !== 'identity') {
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
    ok: allTargetsTranslated,
    source_lang: sourceLang,
    provider: allTargetsTranslated ? provider : 'fallback',
    translations,
    attachment_labels: attachmentLabels,
    ...(allTargetsTranslated
      ? {}
      : { error: 'Translation provider temporarily unavailable. Please retry.' }),
  })
}
