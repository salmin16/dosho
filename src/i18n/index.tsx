import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react'
import en from './locales/en.json'
import sw from './locales/sw.json'
import es from './locales/es.json'
import { getLocalizedFixtures, localizeProject, translateValue } from './fixtures-translations'
import { useCurrency } from '../lib/currency'
import { hasPreferencesConsent } from '../components/CookieConsentBanner'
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

const STORAGE_KEY = 'mc:lang'
const LANGUAGE_CHANGE_EVENT = 'mineconnect:language-changed'

const DATE_LOCALES: Record<LanguageCode, string> = {
  en: 'en-GB',
  sw: 'sw-TZ',
  es: 'es-ES',
}

function isValidLang(val: unknown): val is LanguageCode {
  return typeof val === 'string' && LANGUAGES.some((l) => l.code === val)
}

function readInitialLang(): LanguageCode {
  if (typeof window === 'undefined') return 'en'
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY)
    if (isValidLang(saved)) return saved
  } catch {
    // ignore storage errors
  }
  return 'en'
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
  const [lang, setLangState] = useState<LanguageCode>(() => readInitialLang())
  // Subscribe LanguageProvider to active currency & exchange rates so all consumers re-render immediately on currency change
  const { currency, rateForSelected, convertText } = useCurrency()

  useEffect(() => {
    const initial = readInitialLang()
    setLangState(initial)
    if (typeof document !== 'undefined') {
      document.documentElement.lang = initial
    }

    const handleLangSync = (e: Event) => {
      const custom = e as CustomEvent<
        LanguageCode | { currency?: string; language?: LanguageCode }
      >
      const nextLang =
        typeof custom.detail === 'string'
          ? custom.detail
          : custom.detail?.language
      if (nextLang && isValidLang(nextLang)) {
        setLangState(nextLang)
        document.documentElement.lang = nextLang
      } else {
        const stored = readInitialLang()
        setLangState(stored)
        document.documentElement.lang = stored
      }
    }

    window.addEventListener(LANGUAGE_CHANGE_EVENT, handleLangSync)
    window.addEventListener('app-localization-update', handleLangSync)
    window.addEventListener('storage', handleLangSync)
    return () => {
      window.removeEventListener(LANGUAGE_CHANGE_EVENT, handleLangSync)
      window.removeEventListener('app-localization-update', handleLangSync)
      window.removeEventListener('storage', handleLangSync)
    }
  }, [])

  const setLang = useCallback((next: LanguageCode) => {
    if (!isValidLang(next)) return
    setLangState(next)
    try {
      if (hasPreferencesConsent()) {
        localStorage.setItem(STORAGE_KEY, next)
      }
      if (typeof window !== 'undefined') {
        const currentCurrency =
          window.localStorage.getItem('mineconnect.currency.v1') || 'USD'
        window.dispatchEvent(new CustomEvent(LANGUAGE_CHANGE_EVENT, { detail: next }))
        window.dispatchEvent(
          new CustomEvent('app-localization-update', {
            detail: { currency: currentCurrency, language: next },
          })
        )
      }
    } catch {
      // Ignore storage access errors
    }
    if (typeof document !== 'undefined') {
      document.documentElement.lang = next
    }
  }, [])

  const t = useCallback(
    (key: TranslationKey, vars?: Record<string, string | number>) => {
      const dict = DICTIONARIES[lang] ?? DICTIONARIES.en
      let str = dict[key] ?? DICTIONARIES.en[key] ?? key
      if (vars) {
        for (const [k, v] of Object.entries(vars)) {
          str = str.replaceAll(`{${k}}`, String(v))
        }
      }
      return convertText(str)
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
    (iso: string) => {
      try {
        return new Date(iso + 'T00:00:00').toLocaleDateString(DATE_LOCALES[lang], {
          day: 'numeric',
          month: 'short',
          year: 'numeric',
        })
      } catch {
        return iso
      }
    },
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
 * Lightweight reactive language hook strictly isolated from Currency / live FX ticks.
 * Re-renders ONLY when the user switches language (never on background price/FX updates).
 */
export function useActiveLanguage(): LanguageCode {
  const [lang, setLang] = useState<LanguageCode>(() => {
    if (typeof document !== 'undefined' && isValidLang(document.documentElement.lang)) {
      return document.documentElement.lang
    }
    return readInitialLang()
  })

  useEffect(() => {
    const syncFromDomOrStorage = () => {
      if (typeof document !== 'undefined' && isValidLang(document.documentElement.lang)) {
        setLang(document.documentElement.lang)
        return
      }
      setLang(readInitialLang())
    }

    const handleLangEvent = (e: Event) => {
      const custom = e as CustomEvent<
        LanguageCode | { currency?: string; language?: LanguageCode }
      >
      const next =
        typeof custom.detail === 'string' ? custom.detail : custom.detail?.language
      if (next && isValidLang(next)) {
        setLang(next)
      } else {
        syncFromDomOrStorage()
      }
    }

    syncFromDomOrStorage()
    window.addEventListener(LANGUAGE_CHANGE_EVENT, handleLangEvent)
    window.addEventListener('app-localization-update', handleLangEvent)
    window.addEventListener('storage', syncFromDomOrStorage)
    return () => {
      window.removeEventListener(LANGUAGE_CHANGE_EVENT, handleLangEvent)
      window.removeEventListener('app-localization-update', handleLangEvent)
      window.removeEventListener('storage', syncFromDomOrStorage)
    }
  }, [])

  return lang
}
