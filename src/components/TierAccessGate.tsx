'use client'

import { memo } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BookOpen,
  CheckCircle2,
  Compass,
  Lock,
  LogIn,
  ShieldCheck,
  TrendingUp,
  UserPlus,
} from 'lucide-react'
import { useLanguageUi } from '../i18n'
import { StackedBrandLockup } from './Header'
import type { AccountBillingState } from '../types/database'

export interface TierAccessGateProps {
  feature: 'markets' | 'map'
  accountState?: AccountBillingState
}

export interface AuthRequiredGateProps {
  feature: 'markets' | 'map' | 'knowledge'
  nextPath: string
}

/**
 * Warm-parchment authentication gate shown to unauthenticated visitors attempting
 * to open protected intelligence routes (`Markets`, `GIS Map`, or `Knowledge Desk`).
 * Uses the stacked MineConnect brand lockup (emblem on top, wordmark below) and
 * directs visitors cleanly to Sign In or Create an Account.
 * Strictly isolated from background live market/FX price ticks (`useLanguageUi` + `React.memo`).
 */
export const AuthRequiredGate = memo(function AuthRequiredGate({
  feature,
  nextPath,
}: AuthRequiredGateProps) {
  const { lang, ui } = useLanguageUi()
  const safeNext =
    nextPath.startsWith('/') && !nextPath.startsWith('//') ? nextPath : '/dashboard'

  const Icon =
    feature === 'markets'
      ? TrendingUp
      : feature === 'map'
        ? Compass
        : BookOpen

  const eyebrow =
    feature === 'markets'
      ? ui('Markets Terminal · Member Access', 'Kituo cha Masoko · Ufikiaji wa Wanachama')
      : feature === 'map'
        ? ui('Tanzania Regional GIS Map · Member Access', 'Ramani ya GIS Tanzania · Ufikiaji wa Wanachama')
        : ui('Knowledge and Sector Desk · Member Access', 'Dawati la Maarifa · Ufikiaji wa Wanachama')

  const heading =
    feature === 'markets'
      ? ui('Sign in to access Markets intelligence', 'Ingia ili kufikia kituo cha Masoko')
      : feature === 'map'
        ? ui('Sign in to access the Tanzania GIS Map', 'Ingia ili kufikia Ramani ya GIS Tanzania')
        : ui('Sign in to access the Knowledge Desk', 'Ingia ili kufikia Dawati la Maarifa')

  const body =
    feature === 'markets'
      ? ui(
          'Live mineral valuation benchmarks, interactive trend charts, and statutory royalty tables require a MineConnect account. Sign in or create an account to continue.',
          'Bei elekezi za madini, chati za mwenendo na jedwali za mrabaha wa kisheria zinahitaji akaunti ya MineConnect. Ingia au fungua akaunti ili kuendelea.',
        )
      : feature === 'map'
        ? ui(
            'The interactive 31-region Tanzania mining GIS map, district filters, and tenement pins require a MineConnect account. Sign in or create an account to continue.',
            'Ramani shirikishi ya GIS ya mikoa 31 Tanzania, vichujio vya wilaya na alama za maeneo ya leseni zinahitaji akaunti ya MineConnect. Ingia au fungua akaunti ili kuendelea.',
          )
        : ui(
            'Tanzanian mining licensing guides, compliance checklists, education resources, and dated Mining Commission notices require a MineConnect account. Sign in or create an account to read.',
            'Miongozo ya leseni za madini Tanzania, orodha za uzingatiaji, rasilimali za elimu na matangazo ya Tume ya Madini zinahitaji akaunti ya MineConnect. Ingia au fungua akaunti ili kusoma.',
          )

  const tierNoticeLead =
    feature === 'knowledge'
      ? ui('Included on all member tiers:', 'Imejumuishwa kwenye mipango yote ya wanachama:')
      : ui('Subscription tier requirement:', 'Mahitaji ya mpango wa usajili:')

  const tierNoticeBody =
    feature === 'knowledge'
      ? ui(
          'Once signed in, full four-pillar Knowledge Desk access is open on Free Explorer, Operator Pro, and Institutional / JV Desk accounts.',
          'Ukishaingia, ufikiaji kamili wa Dawati la Maarifa uko wazi kwa akaunti za Free Explorer, Operator Pro na Institutional / JV Desk.',
        )
      : feature === 'markets'
        ? ui(
            'After signing in, full Markets terminal access is enabled for Operator Pro and Institutional / JV Desk subscribers. Free Explorer members can browse the Knowledge Desk or upgrade anytime.',
            'Baada ya kuingia, ufikiaji kamili wa kituo cha Masoko unapatikana kwa Operator Pro na Institutional / JV Desk. Wanachama wa Free Explorer wanaweza kutumia Dawati la Maarifa au kuboresha mpango wakati wowote.',
          )
        : ui(
            'After signing in, full 31-region GIS Map access is enabled for Operator Pro and Institutional / JV Desk subscribers. Free Explorer members can browse the Knowledge Desk or upgrade anytime.',
            'Baada ya kuingia, ufikiaji kamili wa Ramani ya GIS ya mikoa 31 unapatikana kwa Operator Pro na Institutional / JV Desk. Wanachama wa Free Explorer wanaweza kutumia Dawati la Maarifa au kuboresha mpango wakati wowote.',
          )

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8 xl:px-10">
        <section className="mx-auto w-full max-w-xl min-w-0 overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 shadow-2xs sm:p-8">
          <StackedBrandLockup />

          <div className="flex flex-wrap items-center justify-between gap-2.5">
            <p className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
              <Icon size={14} className="shrink-0" />
              <span>{eyebrow}</span>
            </p>
            <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
              <Lock size={11} className="shrink-0 text-[#B85D19]" />
              <span>{ui('Sign In Required', 'Ingia Kwanza')}</span>
            </span>
          </div>

          <h1 className="mt-4 font-display break-words text-3xl font-light leading-[1.1] tracking-tight text-[#1C1917] text-balance sm:text-4xl">
            {heading}
          </h1>

          <p className="mt-3 break-words font-sans text-sm leading-relaxed text-[#44403C] sm:text-base">
            {body}
          </p>

          <div className="mt-5 flex min-w-0 items-start gap-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]/75 px-4 py-3.5 text-xs leading-relaxed text-[#44403C] sm:text-sm">
            <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#B85D19]" />
            <p className="min-w-0 flex-1 break-words">
              <strong className="font-semibold text-[#1C1917]">{tierNoticeLead}</strong>{' '}
              {tierNoticeBody}
            </p>
          </div>

          <div className="mt-6 flex flex-col gap-3 border-t border-[#E6DFD3] pt-5 sm:flex-row sm:items-center">
            <Link
              to="/login"
              search={{ next: safeNext, reason: 'membership_required' }}
              className="inline-flex min-h-[44px] w-full flex-1 items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 font-sans text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
            >
              <LogIn size={15} className="shrink-0" />
              <span>{ui('Sign In', 'Ingia')}</span>
            </Link>

            <Link
              to="/signup"
              search={{ next: safeNext, reason: 'membership_required' }}
              className="inline-flex min-h-[44px] w-full flex-1 items-center justify-center gap-2 rounded-xl border border-[#DDD4C4] bg-white px-5 py-2.5 font-sans text-sm font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
            >
              <UserPlus size={15} className="shrink-0 text-[#B85D19]" />
              <span>{ui('Create an Account', 'Fungua Akaunti')}</span>
            </Link>
          </div>
        </section>
      </div>
    </div>
  )
})

/**
 * Warm-parchment tier upgrade gate shown ONLY to authenticated Free Explorer
 * (or dormant/expired) accounts when accessing Operator Pro+ features
 * (`Markets` and `GIS Map`).
 * `Knowledge` remains open across signed-in Explorer, Operator Pro, and Institutional tiers.
 * Strictly isolated from background live market/FX price ticks (`useLanguageUi` + `React.memo`).
 */
const TierAccessGate = memo(function TierAccessGate({
  feature,
  accountState = 'free',
}: TierAccessGateProps) {
  const { lang, ui } = useLanguageUi()
  const isDormant = accountState === 'dormant'
  const isMarkets = feature === 'markets'

  const Icon = isMarkets ? TrendingUp : Compass

  const eyebrow = isMarkets
    ? ui(
        'Markets Terminal · Operator Pro and Institutional',
        'Kituo cha Masoko · Operator Pro na Institutional',
      )
    : ui(
        'Tanzania Regional GIS Map · Operator Pro and Institutional',
        'Ramani ya GIS Tanzania · Operator Pro na Institutional',
      )

  const heading = isMarkets
    ? ui(
        'Upgrade to unlock full Markets intelligence',
        'Boresha mpango kufungua kituo kamili cha Masoko',
      )
    : ui(
        'Upgrade to unlock the 31-region Tanzania GIS Map',
        'Boresha mpango kufungua Ramani ya GIS ya mikoa 31',
      )

  const body = isDormant
    ? isMarkets
      ? ui(
          'Your paid subscription is currently dormant. Renew Operator Pro or Institutional / JV Desk to restore live mineral valuation benchmarks, interactive trend charts, and multi-currency CSV exports.',
          'Usajili wako wa malipo umesimama kwa sasa. Huisha Operator Pro au Institutional / JV Desk kurejesha bei elekezi za madini, chati za mwenendo na upakuaji wa CSV.',
        )
      : ui(
          'Your paid subscription is currently dormant. Renew Operator Pro or Institutional / JV Desk to restore interactive 31-region ADM1 GIS exploration, dependent district filters, and mapped tenement dossiers.',
          'Usajili wako wa malipo umesimama kwa sasa. Huisha Operator Pro au Institutional / JV Desk kurejesha ramani ya GIS ya mikoa 31, vichujio vya wilaya na taarifa za maeneo ya madini.',
        )
    : isMarkets
      ? ui(
          'Your Free Explorer account includes full access to the MineConnect Knowledge Desk and public listing previews. Upgrade to Operator Pro or Institutional / JV Desk to unlock full Markets terminal access.',
          'Akaunti yako ya Free Explorer inajumuisha Dawati kamili la Maarifa na muhtasari wa fursa za umma. Boresha hadi Operator Pro au Institutional / JV Desk kufungua kituo kamili cha Masoko.',
        )
      : ui(
          'Your Free Explorer account includes full access to the MineConnect Knowledge Desk and public listing previews. Upgrade to Operator Pro or Institutional / JV Desk to unlock the interactive Tanzania GIS Map.',
          'Akaunti yako ya Free Explorer inajumuisha Dawati kamili la Maarifa na muhtasari wa fursa za umma. Boresha hadi Operator Pro au Institutional / JV Desk kufungua Ramani shirikishi ya GIS Tanzania.',
        )

  const highlights = isMarkets
    ? [
        ui(
          'Live global spot, regional Mineral Market, and Buying Centre valuation benchmarks',
          'Bei elekezi za soko la dunia, Masoko ya Madini ya mikoa na Vituo vya Ununuzi',
        ),
        ui(
          'Interactive historical trend charts and statutory royalty calculators (Mining Act Cap. 123)',
          'Chati shirikishi za mwenendo wa bei na vikokotoo vya mrabaha (Sheria ya Madini Sura 123)',
        ),
        ui(
          'Multi-currency valuation CSV exports alongside full 31-region GIS Map access',
          'Upakuaji wa CSV kwa sarafu mbalimbali pamoja na ufikiaji kamili wa Ramani ya GIS',
        ),
      ]
    : [
        ui(
          'Interactive 31-region (Mikoa) and dependent district (Wilaya) mining GIS filters',
          'Ramani shirikishi ya mikoa 31 na vichujio tegemezi vya wilaya za madini Tanzania',
        ),
        ui(
          'Mineral, opportunity stream, and project stage spatial discovery across Tanzania',
          'Ugunduzi wa madini, aina za fursa na hatua za miradi kijiografia kote Tanzania',
        ),
        ui(
          'Direct tenement dossier previews alongside full live Markets terminal access',
          'Taarifa za maeneo ya leseni pamoja na ufikiaji kamili wa kituo cha Masoko',
        ),
      ]

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 py-8 sm:px-6 sm:py-12 lg:px-8 xl:px-10">
        <section className="mx-auto w-full max-w-3xl min-w-0 overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] shadow-2xs">
          {/* Header Band */}
          <div className="border-b border-[#E6DFD3] px-6 py-6 sm:px-8 sm:py-8">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <p className="inline-flex items-center gap-2 font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                <Icon size={14} className="shrink-0" />
                <span>{eyebrow}</span>
              </p>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-3 py-1 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                <Lock size={11} className="shrink-0 text-[#B85D19]" />
                <span>
                  {isDormant
                    ? ui('Dormant Plan', 'Mpango Umesimama')
                    : ui('Free Explorer', 'Free Explorer')}
                </span>
              </span>
            </div>

            <h1 className="mt-4 font-display break-words text-3xl font-light leading-[1.1] tracking-tight text-[#1C1917] text-balance sm:text-4xl">
              {heading}
            </h1>
            <p className="mt-3 break-words font-sans text-sm leading-relaxed text-[#44403C] sm:text-base">
              {body}
            </p>
          </div>

          {/* Included Highlights + Tier Summary */}
          <div className="space-y-6 px-6 py-6 sm:px-8 sm:py-7">
            <div className="rounded-xl border border-[#DDD4C4] bg-[#F3EFE6]/75 p-5">
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.15em] text-[#57534E]">
                {ui(
                  'Included with Operator Pro and Institutional / JV Desk',
                  'Inapatikana katika Operator Pro na Institutional / JV Desk',
                )}
              </p>
              <ul className="mt-3.5 space-y-2.5">
                {highlights.map((item) => (
                  <li
                    key={item}
                    className="flex min-w-0 items-start gap-2.5 text-sm leading-relaxed text-[#1C1917]"
                  >
                    <CheckCircle2
                      size={15}
                      className="mt-0.5 shrink-0 text-[#B85D19]"
                    />
                    <span className="min-w-0 flex-1 break-words">{item}</span>
                  </li>
                ))}
              </ul>
            </div>

            {/* Free Explorer Knowledge Desk Note */}
            <div className="flex min-w-0 items-start gap-3 rounded-xl border border-[#DDD4C4] bg-white px-4 py-3.5 text-xs leading-relaxed text-[#44403C] sm:text-sm">
              <ShieldCheck size={16} className="mt-0.5 shrink-0 text-[#B85D19]" />
              <p className="min-w-0 flex-1 break-words">
                <strong className="font-semibold text-[#1C1917]">
                  {ui('Included on Free Explorer:', 'Imejumuishwa kwenye Free Explorer:')}
                </strong>{' '}
                {ui(
                  'Full four-pillar Knowledge Desk access (Madini Portal and Licensing, Compliance and Mineral Trade, Mining Education and Careers, and Sector News and Notices) remains open on all tiers.',
                  'Ufikiaji kamili wa Dawati la Maarifa (Mfumo wa Madini na Leseni, Uzingatiaji na Biashara, Elimu ya Madini na Habari za Sekta) uko wazi kwa mipango yote.',
                )}
              </p>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-col gap-3 border-t border-[#E6DFD3] pt-5 sm:flex-row sm:flex-wrap sm:items-center">
              <Link
                to="/pricing"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 font-sans text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] sm:w-auto"
              >
                <span>
                  {isDormant
                    ? ui('Renew Subscription Plan', 'Huisha Mpango wa Usajili')
                    : ui('Upgrade to Operator Pro', 'Boresha hadi Operator Pro')}
                </span>
                <ArrowRight size={15} className="shrink-0" />
              </Link>

              <Link
                to="/knowledge"
                className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-xl border border-[#DDD4C4] bg-white px-5 py-2.5 font-sans text-sm font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] sm:w-auto"
              >
                <BookOpen size={15} className="shrink-0 text-[#B85D19]" />
                <span>
                  {ui('Explore Knowledge Desk', 'Fungua Dawati la Maarifa')}
                </span>
              </Link>
            </div>
          </div>
        </section>
      </div>
    </div>
  )
})

export default TierAccessGate
