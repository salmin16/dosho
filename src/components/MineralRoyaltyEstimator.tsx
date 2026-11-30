'use client'

import { memo, useMemo, useState } from 'react'
import { Calculator, Info, RotateCcw } from 'lucide-react'

type EstimatorCurrency = 'USD' | 'TZS'
type RoyaltyCategoryId =
  | 'gold_metallic'
  | 'gemstones'
  | 'industrial'
  | 'construction_quarry'

interface RoyaltyCategoryPreset {
  id: RoyaltyCategoryId
  label: string
  examples: string
  defaultRoyaltyPct: number
  defaultClearingPct: number
}

const ROYALTY_CATEGORY_PRESETS: readonly RoyaltyCategoryPreset[] = [
  {
    id: 'gold_metallic',
    label: 'Gold & Metallic',
    examples: 'Gold, copper, silver, tin, nickel, lithium, rare earths',
    defaultRoyaltyPct: 6.0,
    defaultClearingPct: 1.0,
  },
  {
    id: 'gemstones',
    label: 'Gemstones',
    examples: 'Tanzanite, ruby, sapphire, emerald, diamond (rough/uncut default)',
    defaultRoyaltyPct: 6.0,
    defaultClearingPct: 1.0,
  },
  {
    id: 'industrial',
    label: 'Industrial Minerals',
    examples: 'Graphite, coal, limestone, gypsum, kaolin, phosphate, salt',
    defaultRoyaltyPct: 3.0,
    defaultClearingPct: 1.0,
  },
  {
    id: 'construction_quarry',
    label: 'Construction & Quarry',
    examples: 'Aggregates, building stone, sand, gravel, clay',
    defaultRoyaltyPct: 3.0,
    defaultClearingPct: 1.0,
  },
] as const

function parseNumericInput(raw: string): number {
  const cleaned = raw.replace(/,/g, '').trim()
  if (!cleaned) return 0
  const n = Number(cleaned)
  return Number.isFinite(n) && n >= 0 ? n : 0
}

function clampPercentage(raw: string): number {
  const n = parseNumericInput(raw)
  return Math.min(100, Math.max(0, n))
}

function formatEstimatorAmount(value: number, currency: EstimatorCurrency): string {
  if (currency === 'TZS') {
    return `TZS ${Math.round(value).toLocaleString('en-US')}`
  }
  return `$${value.toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`
}

/**
 * Tanzania Mineral Royalty & Clearing Fee Estimator
 * Strictly isolated via React.memo from background live market/FX price ticks
 * so user inputs, custom rate overrides, and computed outputs never reset or flicker.
 */
const MineralRoyaltyEstimator = memo(function MineralRoyaltyEstimator({
  language,
}: {
  language: string
}) {
  const ui = (en: string, sw: string, es: string) =>
    language === 'sw' ? sw : language === 'es' ? es : en

  const [categoryId, setCategoryId] = useState<RoyaltyCategoryId>('gold_metallic')
  const [currency, setCurrency] = useState<EstimatorCurrency>('USD')
  const [grossInput, setGrossInput] = useState<string>('100000')
  const [royaltyInput, setRoyaltyInput] = useState<string>('6.0')
  const [clearingInput, setClearingInput] = useState<string>('1.0')

  const activePreset = useMemo(
    () =>
      ROYALTY_CATEGORY_PRESETS.find((c) => c.id === categoryId) ??
      ROYALTY_CATEGORY_PRESETS[0],
    [categoryId],
  )

  const handleSelectCategory = (preset: RoyaltyCategoryPreset) => {
    setCategoryId(preset.id)
    setRoyaltyInput(preset.defaultRoyaltyPct.toFixed(1))
    setClearingInput(preset.defaultClearingPct.toFixed(1))
  }

  const handleResetDefaults = () => {
    setRoyaltyInput(activePreset.defaultRoyaltyPct.toFixed(1))
    setClearingInput(activePreset.defaultClearingPct.toFixed(1))
  }

  const grossValue = parseNumericInput(grossInput)
  const royaltyPct = clampPercentage(royaltyInput)
  const clearingPct = clampPercentage(clearingInput)

  const estimatedRoyalty = (grossValue * royaltyPct) / 100
  const estimatedClearing = (grossValue * clearingPct) / 100
  const totalDeductions = estimatedRoyalty + estimatedClearing
  const netRealization = Math.max(0, grossValue - totalDeductions)
  const netRetentionPct =
    grossValue > 0 ? Math.max(0, (netRealization / grossValue) * 100) : 0

  const isCustomized =
    Math.abs(royaltyPct - activePreset.defaultRoyaltyPct) > 0.001 ||
    Math.abs(clearingPct - activePreset.defaultClearingPct) > 0.001

  return (
    <section
      aria-labelledby="mineral-royalty-estimator-heading"
      className="border-t border-[#E4DDD0] bg-[#F3EFE6] px-4 py-12 text-[#1C1917] sm:px-6 lg:px-8 lg:py-16 xl:px-10"
    >
      <div className="mx-auto w-full max-w-[1920px]">
        <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8 lg:p-10">
          {/* Header */}
          <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-6 lg:flex-row lg:items-end">
            <div className="max-w-2xl">
              <div className="flex items-center gap-2 text-[#B85D19]">
                <Calculator size={16} />
                <span className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em]">
                  {ui(
                    'Tanzania Statutory Planning Tool',
                    'Kikokotoo Elekezi cha Mrabaha na Ukaguzi',
                    'Herramienta de Planificación Mineral',
                  )}
                </span>
              </div>
              <h2
                id="mineral-royalty-estimator-heading"
                className="mt-2 font-display text-3xl font-light leading-[1.08] text-[#1C1917] md:text-4xl"
              >
                {ui(
                  'Mineral Royalty & Clearing Fee Estimator',
                  'Kikokotoo cha Mrabaha na Ada ya Ukaguzi wa Madini',
                  'Estimador de Regalías y Tarifas de Inspección Mineral',
                )}
              </h2>
              <p className="mt-2 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                {ui(
                  'Model indicative royalty and clearing/inspection deductions by mineral category in USD or TZS. Default rates remain editable for refined, value-added, or site-specific scenarios.',
                  'Kadiria makato elekezi ya mrabaha na ada ya ukaguzi kulingana na kundi la madini kwa USD au TZS. Viwango elekezi vinaweza kurekebishwa kulingana na hali ya mauzo.',
                  'Modele deducciones indicativas de regalías y tarifas de inspección por categoría mineral en USD o TZS. Las tasas predeterminadas son editables.',
                )}
              </p>
            </div>

            {isCustomized && (
              <button
                type="button"
                onClick={handleResetDefaults}
                className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 self-start rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] px-3.5 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] lg:self-end"
              >
                <RotateCcw size={13} />
                <span>Reset Category Defaults</span>
              </button>
            )}
          </div>

          {/* 12-Column Grid: Inputs (7 cols) + Breakdown Ledger (5 cols) */}
          <div className="mt-7 grid grid-cols-1 gap-8 lg:grid-cols-12 lg:items-start">
            {/* Left: Inputs */}
            <div className="space-y-6 lg:col-span-7">
              {/* Mineral Category Selector */}
              <div>
                <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                  1. Mineral Category
                </span>
                <div className="mt-2.5 grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                  {ROYALTY_CATEGORY_PRESETS.map((preset) => {
                    const active = preset.id === categoryId
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectCategory(preset)}
                        className={`flex flex-col rounded-xl border p-3.5 text-left transition ${
                          active
                            ? 'border-[1.5px] border-[#B85D19] bg-[#FDF6EE]'
                            : 'border-[#DDD4C4] bg-white hover:border-[#B85D19]/50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-sans text-sm font-semibold text-[#1C1917]">
                            {preset.label}
                          </span>
                          <span
                            className={`font-mono text-[10.5px] font-semibold tabular-nums ${
                              active ? 'text-[#B85D19]' : 'text-[#57534E]'
                            }`}
                          >
                            {preset.defaultRoyaltyPct.toFixed(0)}% +{' '}
                            {preset.defaultClearingPct.toFixed(0)}%
                          </span>
                        </div>
                        <span className="mt-1 text-xs leading-snug text-[#57534E]">
                          {preset.examples}
                        </span>
                      </button>
                    )
                  })}
                </div>
              </div>

              {/* Gross Value & Currency Selector */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-[1fr_auto] sm:items-end">
                <div>
                  <label
                    htmlFor="estimator-gross-value"
                    className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    2. Gross Valuation ({currency})
                  </label>
                  <div className="relative mt-1.5">
                    <span className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#57534E]">
                      {currency === 'USD' ? '$' : 'TZS'}
                    </span>
                    <input
                      id="estimator-gross-value"
                      type="text"
                      inputMode="decimal"
                      value={grossInput}
                      onChange={(e) => {
                        const val = e.target.value.replace(/[^0-9.,]/g, '')
                        setGrossInput(val)
                      }}
                      placeholder={currency === 'USD' ? '100000' : '250000000'}
                      className={`min-h-[46px] w-full rounded-xl border border-[#DDD4C4] bg-white py-2.5 pr-4 font-mono text-base font-medium text-[#1C1917] tabular-nums focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20 ${
                        currency === 'USD' ? 'pl-8' : 'pl-12'
                      }`}
                    />
                  </div>
                </div>

                <div>
                  <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                    Currency
                  </span>
                  <div
                    role="group"
                    aria-label="Estimator Currency"
                    className="mt-1.5 inline-flex w-full rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-1 sm:w-auto"
                  >
                    {(['USD', 'TZS'] as const).map((curr) => {
                      const active = currency === curr
                      return (
                        <button
                          key={curr}
                          type="button"
                          aria-pressed={active}
                          onClick={() => setCurrency(curr)}
                          className={`min-h-[38px] flex-1 rounded-lg px-4 py-1.5 font-mono text-xs font-semibold transition sm:flex-initial ${
                            active
                              ? 'bg-[#B85D19] text-[#FAF8F5] shadow-2xs'
                              : 'text-[#57534E] hover:text-[#1C1917]'
                          }`}
                        >
                          {curr}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </div>

              {/* Editable Royalty & Clearing Fee Rates */}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div>
                  <label
                    htmlFor="estimator-royalty-rate"
                    className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    3. Royalty Rate (%)
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="estimator-royalty-rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={royaltyInput}
                      onChange={(e) => setRoyaltyInput(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 pr-9 font-mono text-base font-medium text-[#1C1917] tabular-nums focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                    />
                    <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#57534E]">
                      %
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#57534E]">
                    Category default: {activePreset.defaultRoyaltyPct.toFixed(1)}%
                  </p>
                </div>

                <div>
                  <label
                    htmlFor="estimator-clearing-rate"
                    className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    4. Clearing / Inspection Fee (%)
                  </label>
                  <div className="relative mt-1.5">
                    <input
                      id="estimator-clearing-rate"
                      type="number"
                      min="0"
                      max="100"
                      step="0.1"
                      value={clearingInput}
                      onChange={(e) => setClearingInput(e.target.value)}
                      className="min-h-[44px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 pr-9 font-mono text-base font-medium text-[#1C1917] tabular-nums focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                    />
                    <span className="pointer-events-none absolute right-3.5 top-1/2 -translate-y-1/2 font-mono text-xs font-semibold text-[#57534E]">
                      %
                    </span>
                  </div>
                  <p className="mt-1 text-[11px] text-[#57534E]">
                    Category default: {activePreset.defaultClearingPct.toFixed(1)}%
                  </p>
                </div>
              </div>
            </div>

            {/* Right: Line-by-Line Breakdown Ledger */}
            <div className="rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6]/75 p-5 sm:p-6 lg:col-span-5">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#E0D8C9] pb-3.5">
                <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1C1917]">
                  Indicative Deduction Summary
                </span>
                <span className="font-sans text-xs font-semibold text-[#B85D19]">
                  {activePreset.label}
                </span>
              </div>

              <dl className="mt-4 space-y-3.5 text-sm">
                <div className="flex items-baseline justify-between gap-4">
                  <dt className="font-sans text-[#3F3F46]">Gross Valuation</dt>
                  <dd className="font-mono text-base font-semibold text-[#1C1917] tabular-nums">
                    {formatEstimatorAmount(grossValue, currency)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-4 border-t border-[#E6DFD3] pt-3">
                  <dt className="font-sans text-[#3F3F46]">
                    Estimated Royalty{' '}
                    <span className="font-mono text-xs text-[#57534E] tabular-nums">
                      ({royaltyPct.toFixed(1)}%)
                    </span>
                  </dt>
                  <dd className="font-mono text-sm font-semibold text-[#9A470E] tabular-nums">
                    − {formatEstimatorAmount(estimatedRoyalty, currency)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-4 border-t border-[#E6DFD3] pt-3">
                  <dt className="font-sans text-[#3F3F46]">
                    Estimated Clearing / Inspection Fee{' '}
                    <span className="font-mono text-xs text-[#57534E] tabular-nums">
                      ({clearingPct.toFixed(1)}%)
                    </span>
                  </dt>
                  <dd className="font-mono text-sm font-semibold text-[#9A470E] tabular-nums">
                    − {formatEstimatorAmount(estimatedClearing, currency)}
                  </dd>
                </div>

                <div className="flex items-baseline justify-between gap-4 border-t-2 border-[#D6CEC0] pt-4">
                  <div>
                    <dt className="font-display text-xl font-medium text-[#1C1917]">
                      Estimated Net Realization
                    </dt>
                    <span className="font-mono text-[11px] text-[#14532D] tabular-nums">
                      {netRetentionPct.toFixed(1)}% of gross value retained
                    </span>
                  </div>
                  <dd className="font-mono text-xl font-bold text-[#14532D] tabular-nums">
                    {formatEstimatorAmount(netRealization, currency)}
                  </dd>
                </div>
              </dl>

              {/* Statutory Verification Disclaimer */}
              <div className="mt-5 flex items-start gap-2 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-3.5 text-xs leading-relaxed text-[#57534E]">
                <Info size={14} className="mt-0.5 shrink-0 text-[#B85D19]" />
                <p>
                  <strong className="font-semibold text-[#1C1917]">
                    Indicative Estimate Only:
                  </strong>{' '}
                  Figures are for preliminary planning and do not include local service
                  levies, refining/smelting charges, or withholding taxes. Verify final
                  obligations against current statutory Mining Commission (Tume ya Madini)
                  and Tanzania Revenue Authority (TRA) schedules.
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  )
})

export default MineralRoyaltyEstimator
