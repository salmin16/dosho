'use client'

import { memo, useCallback, useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Compass,
  Download,
  Lock,
  MapPin,
  Search,
  ShieldCheck,
  Unlock,
} from 'lucide-react'
import { useI18n } from '../i18n'
import {
  exportDistrictIntelligenceCsv,
  fetchNetworkSupplyIntelligence,
} from '../lib/supplyIntelligence'
import { SUBSCRIPTION_UPDATED_EVENT, useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import type { NetworkSupplyIntelligencePayload } from '../types/database'

/**
 * District-Level Supply & Activity Intelligence + Live Network Counters.
 * - Completely decoupled from background live market/FX price ticks (`React.memo` +
 *   `useI18n()` only — never subscribes to `useLocalization()`).
 * - Server-enforced via `public.get_network_supply_intelligence()` & `get_user_entitlement`:
 *   - 'explorer' / signed-out: Live Network Counters + anonymized `Region (Mkoa)` counts ONLY
 *     (zero counterparty names, zero exact GPS coordinates, zero `District (Wilaya)` rows).
 *   - Active 'operator_pro' / 'institutional' / admin: unlocks full `District (Wilaya)`
 *     supply & demand breakdown + CSV export (`Exports: Yes`).
 */
const DistrictSupplyIntelligenceSection = memo(
  function DistrictSupplyIntelligenceSection() {
    const { lang } = useI18n()
    const ui = (en: string, sw: string, es: string) =>
      lang === 'sw' ? sw : lang === 'es' ? es : en

    const { session, isAdmin } = useAuthState()
    const { isPaidActive, canExportMarkets, subscriptionTier, accountState } =
      useSubscription()

    const [payload, setPayload] =
      useState<NetworkSupplyIntelligencePayload | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState<string | null>(null)

    // Interactive filters (strictly isolated from live FX ticks)
    const [selectedRegion, setSelectedRegion] = useState<string>('all')
    const [districtSearch, setDistrictSearch] = useState<string>('')
    const [activeGranularity, setActiveGranularity] = useState<
      'regional' | 'district'
    >('regional')

    const userId = session?.user.id ?? null

    const loadIntelligence = useCallback(async () => {
      setLoading(true)
      setLoadError(null)
      try {
        const res = await fetchNetworkSupplyIntelligence()
        setPayload(res.data)
        if (res.error) {
          setLoadError(res.error)
        } else if (res.data.access.district_unlocked) {
          setActiveGranularity('district')
        } else {
          setActiveGranularity('regional')
        }
      } finally {
        setLoading(false)
      }
    }, [])

    useEffect(() => {
      void loadIntelligence()
    }, [loadIntelligence, userId, isAdmin, isPaidActive, subscriptionTier, canExportMarkets])

    useEffect(() => {
      const onSubUpdated = () => {
        void loadIntelligence()
      }
      window.addEventListener(SUBSCRIPTION_UPDATED_EVENT, onSubUpdated)
      return () => {
        window.removeEventListener(SUBSCRIPTION_UPDATED_EVENT, onSubUpdated)
      }
    }, [loadIntelligence])

    const districtUnlocked = Boolean(payload?.access.district_unlocked)
    const canExport =
      Boolean(payload?.access.can_export) &&
      (isAdmin || (isPaidActive && canExportMarkets))
    const isDormant = accountState === 'dormant'

    const regionalRows = payload?.regional_summary ?? []
    const districtRows = payload?.district_breakdown ?? []

    const maxRegionalActivity = useMemo(() => {
      if (regionalRows.length === 0) return 1
      return Math.max(1, ...regionalRows.map((r) => r.total_activity))
    }, [regionalRows])

    const availableRegions = useMemo(() => {
      const set = new Set<string>()
      for (const r of regionalRows) set.add(r.region)
      for (const d of districtRows) set.add(d.region)
      return Array.from(set).sort((a, b) => a.localeCompare(b))
    }, [regionalRows, districtRows])

    const filteredDistrictRows = useMemo(() => {
      const q = districtSearch.trim().toLowerCase()
      return districtRows.filter((row) => {
        if (selectedRegion !== 'all' && row.region !== selectedRegion) {
          return false
        }
        if (
          q &&
          !row.district.toLowerCase().includes(q) &&
          !row.region.toLowerCase().includes(q)
        ) {
          return false
        }
        return true
      })
    }, [districtRows, selectedRegion, districtSearch])

    const filteredRegionalRows = useMemo(() => {
      if (selectedRegion === 'all') return regionalRows
      return regionalRows.filter((row) => row.region === selectedRegion)
    }, [regionalRows, selectedRegion])

    const counters = payload?.counters ?? {
      verified_counterparties: 0,
      active_opportunities: 0,
      active_services: 0,
      regions_covered: 0,
    }

    return (
      <section
        aria-label="Live Network Counters and Regional Supply Intelligence"
        className="border-t border-[#E4DDD0] bg-[#F3EFE6] px-4 py-12 text-[#1C1917] sm:px-6 lg:px-8 lg:py-14 xl:px-10"
      >
        <div className="mx-auto w-full max-w-[1920px] space-y-8">
          {/* Editorial Section Header */}
          <div className="flex flex-col justify-between gap-4 lg:flex-row lg:items-end">
            <div className="max-w-3xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {ui(
                  'Live Network Intelligence',
                  'Takwimu za Mtandao wa Madini',
                  'Inteligencia de Red en Vivo',
                )}
              </p>
              <h2 className="mt-2 font-display text-3xl font-light leading-[1.08] text-[#1C1917] md:text-4xl">
                {ui(
                  'Tanzania Mining Supply & Regional Activity',
                  'Usambazaji na Shughuli za Madini Kikanda',
                  'Oferta Minera y Actividad Regional en Tanzania',
                )}
              </h2>
              <p className="mt-2.5 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                {ui(
                  'Real aggregated counts from verified MineConnect counterparties and live marketplace records across Tanzania — isolated from live spot price and FX ticks.',
                  'Hesabu halisi kutoka kwa wahusika waliothibitishwa wa MineConnect na fursa hai kote Tanzania — bila kuathiriwa na mabadiliko ya bei za soko au sarafu.',
                  'Conteos agregados reales de contrapartes verificadas y listados activos en Tanzania — completamente aislados de los precios spot y FX.',
                )}
              </p>
            </div>

            {districtUnlocked ? (
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-3.5 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#14532D]">
                <Unlock size={12} />
                {ui(
                  'District (Wilaya) Intelligence Unlocked',
                  'Takwimu za Wilaya Zimefunguliwa',
                  'Inteligencia Distrital Desbloqueada',
                )}
              </span>
            ) : (
              <span className="inline-flex w-fit items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-[#FAF8F5] px-3.5 py-1.5 font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                <Lock size={12} className="text-[#B85D19]" />
                {ui(
                  'Regional Summary · District Locked',
                  'Muhtasari wa Mkoa · Wilaya Imefungwa',
                  'Resumen Regional · Distrito Bloqueado',
                )}
              </span>
            )}
          </div>

          {/* 1. LIVE NETWORK COUNTERS (3-Metric Editorial Strip) */}
          <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]">
            <dl className="grid grid-cols-1 divide-y divide-[#E6DFD3] sm:grid-cols-3 sm:divide-x sm:divide-y-0">
              <div className="p-6 sm:p-7">
                <dt className="flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  <ShieldCheck size={14} className="shrink-0" />
                  <span>
                    {ui(
                      'Verified Counterparties',
                      'Wahusika Waliothibitishwa',
                      'Contrapartes Verificadas',
                    )}
                  </span>
                </dt>
                <dd className="mt-2.5 font-display text-4xl font-light leading-none text-[#1C1917] tabular-nums sm:text-5xl">
                  {loading && !payload ? '—' : counters.verified_counterparties.toLocaleString()}
                </dd>
                <p className="mt-2 font-sans text-xs text-[#57534E]">
                  {ui(
                    'Approved accounts cleared for direct publishing',
                    'Akaunti zilizoidhinishwa kuchapisha moja kwa moja',
                    'Cuentas aprobadas para publicación directa',
                  )}
                </p>
              </div>

              <div className="p-6 sm:p-7">
                <dt className="flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  <Compass size={14} className="shrink-0" />
                  <span>
                    {ui(
                      'Active Opportunities',
                      'Fursa Hai za Madini',
                      'Oportunidades Activas',
                    )}
                  </span>
                </dt>
                <dd className="mt-2.5 font-display text-4xl font-light leading-none text-[#1C1917] tabular-nums sm:text-5xl">
                  {loading && !payload ? '—' : counters.active_opportunities.toLocaleString()}
                </dd>
                <p className="mt-2 font-sans text-xs text-[#57534E]">
                  {ui(
                    'Live asset/JV listings & open subcontract tenders',
                    'Fursa za miradi na zabuni hai za ukandarasi',
                    'Activos, JV y licitaciones vigentes',
                  )}
                </p>
              </div>

              <div className="p-6 sm:p-7">
                <dt className="flex items-center gap-2 font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  <MapPin size={14} className="shrink-0" />
                  <span>
                    {ui('Regions Covered', 'Mikoa Iliyofikiwa', 'Regiones Cubiertas')}
                  </span>
                </dt>
                <dd className="mt-2.5 font-display text-4xl font-light leading-none text-[#1C1917] tabular-nums sm:text-5xl">
                  {loading && !payload ? '—' : counters.regions_covered.toLocaleString()}
                </dd>
                <p className="mt-2 font-sans text-xs text-[#57534E]">
                  {ui(
                    'Tanzanian Mikoa with verified active supply & demand',
                    'Mikoa ya Tanzania yenye shughuli hai zilizothibitishwa',
                    'Regiones de Tanzania con actividad verificada',
                  )}
                </p>
              </div>
            </dl>
          </div>

          {/* 2. TIER-GATED REGIONAL (MKOA) VS. DISTRICT (WILAYA) BREAKDOWN */}
          <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:p-7">
            <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 lg:flex-row lg:items-center">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setActiveGranularity('regional')}
                  className={`min-h-[38px] rounded-xl border px-4 py-1.5 font-sans text-xs font-semibold transition ${
                    activeGranularity === 'regional'
                      ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                      : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                  }`}
                >
                  {ui(
                    `Region (Mkoa) Summary (${regionalRows.length})`,
                    `Muhtasari wa Mkoa (${regionalRows.length})`,
                    `Resumen por Región (${regionalRows.length})`,
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => setActiveGranularity('district')}
                  className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border px-4 py-1.5 font-sans text-xs font-semibold transition ${
                    activeGranularity === 'district'
                      ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                      : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                  }`}
                >
                  {!districtUnlocked && <Lock size={12} />}
                  <span>
                    {ui(
                      `District (Wilaya) Breakdown${districtUnlocked ? ` (${districtRows.length})` : ''}`,
                      `Mchanganuo wa Wilaya${districtUnlocked ? ` (${districtRows.length})` : ''}`,
                      `Desglose por Distrito${districtUnlocked ? ` (${districtRows.length})` : ''}`,
                    )}
                  </span>
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                {availableRegions.length > 0 && (
                  <label className="flex items-center gap-1.5">
                    <span className="sr-only">Filter by Region (Mkoa)</span>
                    <select
                      value={selectedRegion}
                      onChange={(e) => setSelectedRegion(e.target.value)}
                      className="min-h-[38px] rounded-xl border border-[#DDD4C4] bg-white px-3 py-1.5 font-sans text-xs font-medium text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                    >
                      <option value="all">
                        {ui('All Regions (Mikoa)', 'Mikoa Yote', 'Todas las Regiones')}
                      </option>
                      {availableRegions.map((reg) => (
                        <option key={reg} value={reg}>
                          {reg}
                        </option>
                      ))}
                    </select>
                  </label>
                )}

                {districtUnlocked && activeGranularity === 'district' && (
                  <label className="relative">
                    <span className="sr-only">Search District (Wilaya)</span>
                    <Search
                      size={13}
                      className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-[#57534E]"
                    />
                    <input
                      type="text"
                      value={districtSearch}
                      onChange={(e) => setDistrictSearch(e.target.value)}
                      placeholder={ui(
                        'Filter Wilaya...',
                        'Tafuta Wilaya...',
                        'Filtrar distrito...',
                      )}
                      className="min-h-[38px] w-44 rounded-xl border border-[#DDD4C4] bg-white pl-8 pr-3 py-1.5 font-sans text-xs text-[#1C1917] placeholder:text-[#57534E]/75 focus:border-[#B85D19] focus:outline-none sm:w-52"
                    />
                  </label>
                )}

                {districtUnlocked && canExport && (
                  <button
                    type="button"
                    disabled={filteredDistrictRows.length === 0}
                    onClick={() =>
                      exportDistrictIntelligenceCsv(
                        filteredDistrictRows,
                        selectedRegion,
                      )
                    }
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-1.5 font-sans text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-45"
                  >
                    <Download size={13} />
                    <span>
                      {ui('Export CSV', 'Hamisha CSV', 'Exportar CSV')}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {loadError && (
              <p className="mt-4 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] px-4 py-3 text-xs text-[#7F1D1D]">
                {loadError}
              </p>
            )}

            {/* REGIONAL (MKOA) ANONYMIZED SUMMARY VIEW */}
            {activeGranularity === 'regional' && (
              <div className="mt-5">
                {loading && !payload ? (
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {[0, 1, 2].map((i) => (
                      <div
                        key={i}
                        className="h-24 animate-pulse rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/60"
                      />
                    ))}
                  </div>
                ) : filteredRegionalRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-10 text-center">
                    <p className="font-display text-xl font-light text-[#1C1917]">
                      {ui(
                        'No active regional listings recorded yet',
                        'Hakuna shughuli za kikanda bado',
                        'Aún no hay actividad regional activa',
                      )}
                    </p>
                    <p className="mx-auto mt-1.5 max-w-md text-xs text-[#57534E]">
                      {ui(
                        'As verified counterparties publish live Opportunities and Technical Services, anonymized Region (Mkoa) counts populate here automatically.',
                        'Wahusika waliothibitishwa wakichapisha Fursa na Huduma hai, takwimu za Mkoa huonekana hapa moja kwa moja.',
                        'A medida que contrapartes verificadas publiquen oportunidades y servicios activos, los conteos regionales aparecerán aquí.',
                      )}
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E6DFD3] bg-white">
                    <table className="w-full min-w-[560px] text-left">
                      <thead>
                        <tr className="border-b border-[#E6DFD3] bg-[#F3EFE6]/70 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                          <th className="px-4 py-3">Region (Mkoa)</th>
                          <th className="px-4 py-3 text-right">Active Opportunities</th>
                          <th className="px-4 py-3 text-right">Procurement Tenders</th>
                          <th className="px-4 py-3 text-right">Verified Services</th>
                          <th className="px-4 py-3">Activity Share</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0] text-sm">
                        {filteredRegionalRows.map((row) => {
                          const pct = Math.max(
                            6,
                            Math.round(
                              (row.total_activity / maxRegionalActivity) * 100,
                            ),
                          )
                          return (
                            <tr
                              key={row.region}
                              className="transition hover:bg-[#FAF8F5]"
                            >
                              <td className="px-4 py-3 font-sans font-semibold text-[#1C1917]">
                                <span className="inline-flex items-center gap-1.5">
                                  <MapPin
                                    size={13}
                                    className="shrink-0 text-[#B85D19]"
                                  />
                                  <span>{row.region}</span>
                                </span>
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                                {row.active_opportunities}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-[#3F3F46] tabular-nums">
                                {row.procurement_tenders}
                              </td>
                              <td className="px-4 py-3 text-right font-mono text-xs text-[#3F3F46] tabular-nums">
                                {row.verified_services}
                              </td>
                              <td className="w-48 px-4 py-3">
                                <div className="flex items-center gap-2.5">
                                  <div className="h-2 flex-1 overflow-hidden rounded-full bg-[#EFEAE0]">
                                    <div
                                      className="h-full rounded-full bg-[#B85D19]"
                                      style={{ width: `${pct}%` }}
                                    />
                                  </div>
                                  <span className="w-7 text-right font-mono text-[11px] font-semibold text-[#1C1917] tabular-nums">
                                    {row.total_activity}
                                  </span>
                                </div>
                              </td>
                            </tr>
                          )
                        })}
                      </tbody>
                    </table>
                  </div>
                )}

                {!districtUnlocked && (
                  <div className="mt-4 flex flex-col justify-between gap-4 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 sm:flex-row sm:items-center sm:p-5">
                    <div className="flex items-start gap-3">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#B85D19]">
                        <Lock size={16} />
                      </span>
                      <div className="text-xs leading-relaxed text-[#3F3F46] sm:text-sm">
                        <p className="font-semibold text-[#1C1917]">
                          {isDormant
                            ? 'Renew your subscription to unlock District (Wilaya) Supply Intelligence & CSV Exports'
                            : 'Unlock District (Wilaya) Supply & Demand Breakdown + CSV Export'}
                        </p>
                        <p className="mt-0.5">
                          Regional summaries are anonymized (no counterparty names, coordinates,
                          or district details). Upgrade to{' '}
                          <strong className="text-[#1C1917]">Operator Pro</strong> or{' '}
                          <strong className="text-[#1C1917]">
                            Institutional / JV Desk
                          </strong>{' '}
                          for full District (Wilaya) granularity across opportunities,
                          procurement tenders, and verified service providers.
                        </p>
                      </div>
                    </div>
                    <div className="flex shrink-0 flex-wrap items-center gap-2">
                      {!session && (
                        <Link
                          to="/login"
                          className="inline-flex min-h-[40px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                        >
                          Sign In
                        </Link>
                      )}
                      <Link
                        to="/pricing"
                        search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                        className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                      >
                        <span>
                          {isDormant
                            ? 'Renew Plan'
                            : 'Upgrade to Operator Pro / Institutional'}
                        </span>
                        <ArrowRight size={13} />
                      </Link>
                    </div>
                  </div>
                )}
              </div>
            )}

            {/* DISTRICT (WILAYA) SUPPLY & DEMAND VIEW */}
            {activeGranularity === 'district' && (
              <div className="mt-5">
                {!districtUnlocked ? (
                  /* STRICT WARM-PARCHMENT GATE FOR EXPLORER & SIGNED-OUT VISITORS */
                  <div className="rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6] p-6 sm:p-8">
                    <div className="mx-auto max-w-2xl text-center">
                      <span className="mx-auto inline-flex h-11 w-11 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#B85D19]">
                        <Lock size={19} />
                      </span>
                      <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                        District (Wilaya) Supply &amp; Activity Intelligence
                      </h3>
                      <p className="mt-2 font-sans text-sm leading-relaxed text-[#3F3F46]">
                        District-level breakdowns of active opportunities, open procurement
                        tenders, and verified service providers per{' '}
                        <strong className="font-semibold text-[#1C1917]">
                          District (Wilaya)
                        </strong>{' '}
                        — along with CSV exports (<strong className="text-[#1C1917]">Exports: Yes</strong>)
                        — are reserved for active{' '}
                        <strong className="font-semibold text-[#1C1917]">Operator Pro</strong>{' '}
                        and{' '}
                        <strong className="font-semibold text-[#1C1917]">
                          Institutional / JV Desk
                        </strong>{' '}
                        subscribers.
                      </p>
                      <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                        {!session && (
                          <Link
                            to="/login"
                            className="inline-flex min-h-[44px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white px-5 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                          >
                            Sign In
                          </Link>
                        )}
                        <Link
                          to="/pricing"
                          search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                          className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-5 py-2.5 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                        >
                          <span>
                            {isDormant
                              ? 'Renew Paid Plan'
                              : 'Upgrade to Operator Pro or Institutional'}
                          </span>
                          <ArrowRight size={14} />
                        </Link>
                      </div>
                    </div>
                  </div>
                ) : filteredDistrictRows.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-10 text-center text-xs text-[#57534E]">
                    {districtRows.length === 0
                      ? 'No active district-level listings recorded yet.'
                      : 'No districts match your current Region or Wilaya filter.'}
                  </div>
                ) : (
                  <div className="overflow-x-auto rounded-xl border border-[#E6DFD3] bg-white">
                    <table className="w-full min-w-[660px] text-left">
                      <thead>
                        <tr className="border-b border-[#E6DFD3] bg-[#F3EFE6]/70 font-mono text-[10px] font-semibold uppercase tracking-[0.12em] text-[#57534E]">
                          <th className="px-4 py-3">Region (Mkoa)</th>
                          <th className="px-4 py-3">District (Wilaya)</th>
                          <th className="px-4 py-3 text-right">Asset / JV Opps</th>
                          <th className="px-4 py-3 text-right">Procurement Tenders</th>
                          <th className="px-4 py-3 text-right">Verified Services</th>
                          <th className="px-4 py-3 text-right">Total Activity</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#EFEAE0] text-sm">
                        {filteredDistrictRows.map((row) => (
                          <tr
                            key={`${row.region}::${row.district}`}
                            className="transition hover:bg-[#FAF8F5]"
                          >
                            <td className="px-4 py-3 font-sans text-xs font-medium text-[#57534E]">
                              {row.region}
                            </td>
                            <td className="px-4 py-3 font-sans font-semibold text-[#1C1917]">
                              <span className="inline-flex items-center gap-1.5">
                                <MapPin
                                  size={12}
                                  className="shrink-0 text-[#B85D19]"
                                />
                                <span>{row.district}</span>
                              </span>
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#1C1917] tabular-nums">
                              {row.asset_opportunities}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#B85D19] tabular-nums">
                              {row.procurement_tenders}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs text-[#3F3F46] tabular-nums">
                              {row.verified_services}
                            </td>
                            <td className="px-4 py-3 text-right font-mono text-xs font-semibold text-[#14532D] tabular-nums">
                              {row.total_activity}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      </section>
    )
  },
)

export default DistrictSupplyIntelligenceSection
