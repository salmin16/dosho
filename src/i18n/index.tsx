import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
} from 'react'
import en from './locales/en.json'
import sw from './locales/sw.json'
import es from './locales/es.json'
import { getLocalizedFixtures, localizeProject, translateValue } from './fixtures-translations'
import { useCurrency } from '../lib/currency'
import type { Project } from '../data/fixtures'

export const LANGUAGES = [
  { code: 'en', label: 'English' },
  { code: 'sw', label: 'Kiswahili' },
  { code: 'es', label: 'Español' },
] as const

export type LanguageCode = (typeof LANGUAGES)[number]['code']
export type TranslationKey = keyof typeof en

const DICTIONARIES: Record<LanguageCode, Record<TranslationKey, string>> = {
  en,
  sw,
  es,
}

export const LANGUAGE_STORAGE_KEY = 'mc:lang'
export const LANGUAGE_CHANGE_EVENT = 'mineconnect:language-changed'

const DATE_LOCALES: Record<LanguageCode, string> = {
  en: 'en-GB',
  sw: 'sw-TZ',
  es: 'es-ES',
}

export function isValidLang(val: unknown): val is LanguageCode {
  return typeof val === 'string' && LANGUAGES.some((l) => l.code === val)
}

function readStoredLang(): LanguageCode {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (isValidLang(saved)) return saved
  } catch {
    // ignore localStorage errors
  }
  try {
    const sessionSaved = window.sessionStorage.getItem(LANGUAGE_STORAGE_KEY)
    if (isValidLang(sessionSaved)) return sessionSaved
  } catch {
    // ignore sessionStorage errors
  }
  if (typeof document !== 'undefined' && isValidLang(document.documentElement.lang)) {
    return document.documentElement.lang
  }
  return 'en'
}

// ---------------------------------------------------------------------------
// Single Authoritative Language Store (synchronous, tear-free, FX-tick isolated)
// ---------------------------------------------------------------------------
let activeLangStore: LanguageCode = readStoredLang()
const langSubscribers = new Set<() => void>()
let globalSyncAttached = false

function applyDocumentLang(code: LanguageCode): void {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = code
    document.documentElement.dataset.lang = code
  }
}

function notifyLangSubscribers(): void {
  for (const listener of langSubscribers) {
    try {
      listener()
    } catch {
      // keep notifying remaining subscribers
    }
  }
}

function attachGlobalLanguageSync(): void {
  if (globalSyncAttached || typeof window === 'undefined') return
  globalSyncAttached = true
  applyDocumentLang(activeLangStore)

  window.addEventListener('storage', (e: StorageEvent) => {
    if (e.key !== LANGUAGE_STORAGE_KEY) return
    if (isValidLang(e.newValue) && e.newValue !== activeLangStore) {
      activeLangStore = e.newValue
      applyDocumentLang(activeLangStore)
      notifyLangSubscribers()
    }
  })

  const handleExternalEvent = (e: Event) => {
    const custom = e as CustomEvent<
      LanguageCode | { currency?: string; language?: LanguageCode }
    >
    const candidate =
      typeof custom.detail === 'string' ? custom.detail : custom.detail?.language
    if (isValidLang(candidate) && candidate !== activeLangStore) {
      activeLangStore = candidate
      applyDocumentLang(activeLangStore)
      notifyLangSubscribers()
    }
  }

  window.addEventListener(LANGUAGE_CHANGE_EVENT, handleExternalEvent)
  window.addEventListener('app-localization-update', handleExternalEvent)
}

export function getActiveLanguage(): LanguageCode {
  return activeLangStore
}

/**
 * Authoritative global language setter driven by the main Language Changer.
 * Always persists across reloads and navigation, syncs `<html lang>`, and updates
 * every subscribed route, modal, drawer, and panel in place without page reload.
 */
export function setActiveLanguage(next: LanguageCode): void {
  if (!isValidLang(next)) return
  attachGlobalLanguageSync()
  const changed = activeLangStore !== next
  activeLangStore = next
  applyDocumentLang(next)

  if (typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(LANGUAGE_STORAGE_KEY, next)
    } catch {
      // ignore storage quota/privacy mode errors
    }
    try {
      window.sessionStorage.setItem(LANGUAGE_STORAGE_KEY, next)
    } catch {
      // ignore sessionStorage errors
    }
    if (changed) {
      notifyLangSubscribers()
    }
    try {
      const currentCurrency =
        window.localStorage.getItem('mineconnect.currency.v1') || 'USD'
      window.dispatchEvent(new CustomEvent(LANGUAGE_CHANGE_EVENT, { detail: next }))
      window.dispatchEvent(
        new CustomEvent('app-localization-update', {
          detail: { currency: currentCurrency, language: next },
        }),
      )
    } catch {
      // ignore event dispatch errors
    }
  } else if (changed) {
    notifyLangSubscribers()
  }
}

function subscribeActiveLanguage(listener: () => void): () => void {
  attachGlobalLanguageSync()
  langSubscribers.add(listener)
  return () => {
    langSubscribers.delete(listener)
  }
}

export function translateStaticKey(
  lang: LanguageCode,
  key: TranslationKey,
  vars?: Record<string, string | number>,
): string {
  const dict = DICTIONARIES[lang] ?? DICTIONARIES.en
  let str = dict[key] ?? DICTIONARIES.en[key] ?? key
  if (vars) {
    for (const [k, v] of Object.entries(vars)) {
      str = str.replaceAll(`{${k}}`, String(v))
    }
  }
  return str
}

export function formatLocalizedDate(
  iso: string | Date | null | undefined,
  lang: LanguageCode,
  options: Intl.DateTimeFormatOptions = {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  },
): string {
  if (!iso) return ''
  try {
    const d =
      iso instanceof Date
        ? iso
        : /^\d{4}-\d{2}-\d{2}$/.test(iso.trim())
          ? new Date(`${iso.trim()}T00:00:00`)
          : new Date(iso)
    if (!Number.isFinite(d.getTime())) return String(iso)
    return d.toLocaleDateString(DATE_LOCALES[lang] ?? 'en-GB', options)
  } catch {
    return String(iso)
  }
}

type BaseLocalizedFixtures = ReturnType<typeof getLocalizedFixtures>

export interface LocalizedPlan {
  id: string
  name: string
  price: string
  period: string
  yearly?: string
  highlighted?: boolean
  audience: string
  features: readonly string[]
}

export interface LocalizedFixtures extends Omit<BaseLocalizedFixtures, 'plans' | 'servicesPricing' | 'listPackages'> {
  plans: LocalizedPlan[]
  servicesPricing: Array<Omit<BaseLocalizedFixtures['servicesPricing'][number], 'price'> & { price: string }>
  listPackages: Array<Omit<BaseLocalizedFixtures['listPackages'][number], 'price'> & { price: string }>
}

interface I18nContextValue {
  lang: LanguageCode
  setLang: (lang: LanguageCode) => void
  t: (key: TranslationKey, vars?: Record<string, string | number>) => string
  tv: (value: string) => string
  localizeProject: (project: Project) => Project
  formatDate: (iso: string) => string
  fixtures: LocalizedFixtures
}

const I18nContext = createContext<I18nContextValue | null>(null)

export function LanguageProvider({ children }: { children: React.ReactNode }) {
  // Single authoritative language state (never diverges from useActiveLanguage / LanguageSwitcher)
  const lang = useActiveLanguage()
  // Subscribe LanguageProvider to active currency & exchange rates so price-bearing consumers re-render on currency change
  const { currency, rateForSelected, convertText } = useCurrency()

  useEffect(() => {
    applyDocumentLang(lang)
  }, [lang])

  const setLang = useCallback((next: LanguageCode) => {
    setActiveLanguage(next)
  }, [])

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      return convertText(translateStaticKey(lang, key, vars))
    },
    [lang, currency, rateForSelected, convertText],
  )

  const tv = useCallback(
    (value: string) => convertText(translateValue(value, lang)),
    [lang, currency, rateForSelected, convertText],
  )

  const locProject = useCallback(
    (project: Project) => localizeProject(project, lang),
    [lang, currency, rateForSelected],
  )

  const formatDate = useCallback(
    (iso: string) => formatLocalizedDate(iso, lang),
    [lang],
  )

  const fixtures = useMemo(() => {
    const base = getLocalizedFixtures(lang)
    return {
      ...base,
      opportunityStreams: base.opportunityStreams.map((s) => ({
        ...s,
        typicalValue: convertText(s.typicalValue),
      })),
      plans: base.plans.map((p) => ({
        ...p,
        price: convertText(p.price),
        yearly: 'yearly' in p && p.yearly ? convertText(p.yearly) : undefined,
      })),
      servicesPricing: base.servicesPricing.map((sp) => ({
        ...sp,
        price: convertText(sp.price),
      })),
      listPackages: base.listPackages.map((lp) => ({
        ...lp,
        price: convertText(lp.price),
      })),
    }
  }, [lang, currency, rateForSelected, convertText])

  const value = useMemo<I18nContextValue>(
    () => ({
      lang,
      setLang,
      t,
      tv,
      localizeProject: locProject,
      formatDate,
      fixtures,
    }),
    [lang, setLang, t, tv, locProject, formatDate, fixtures, currency, rateForSelected],
  )

  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>
}

export function useI18n() {
  const ctx = useContext(I18nContext)
  if (!ctx) {
    throw new Error('useI18n must be used within LanguageProvider')
  }
  return ctx
}

/**
 * Authoritative reactive language hook strictly isolated from Currency / live FX ticks.
 * Re-renders ONLY when the user switches language (never on background price/FX updates).
 */
export function useActiveLanguage(): LanguageCode {
  return useSyncExternalStore(
    subscribeActiveLanguage,
    getActiveLanguage,
    () => 'en',
  )
}

/**
 * Full-featured, FX-tick-isolated language UI helper backed by the single authoritative
 * language store. Use across dashboards, forms, modals, badges, drawers, and static/editorial views.
 */
export function useLanguageUi() {
  const lang = useActiveLanguage()

  const ui = useCallback(
    (enText: string, swText: string, esText?: string): string => {
      if (lang === 'sw') return swText
      if (lang === 'es') return esText ?? enText
      return enText
    },
    [lang],
  )

  const tStatic = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) =>
      translateStaticKey(lang, key, vars),
    [lang],
  )

  const formatDate = useCallback(
    (
      iso: string | Date | null | undefined,
      options?: Intl.DateTimeFormatOptions,
    ) => formatLocalizedDate(iso, lang, options),
    [lang],
  )

  const formatNumber = useCallback(
    (n: number, options?: Intl.NumberFormatOptions) => {
      try {
        return new Intl.NumberFormat(DATE_LOCALES[lang] ?? 'en-GB', options).format(n)
      } catch {
        return String(n)
      }
    },
    [lang],
  )

  return useMemo(
    () => ({
      lang,
      setLang: setActiveLanguage,
      ui,
      tStatic,
      formatDate,
      formatNumber,
      dateLocale: DATE_LOCALES[lang] ?? 'en-GB',
    }),
    [lang, ui, tStatic, formatDate, formatNumber],
  )
}
