import { memo, useCallback } from 'react'
import { createFileRoute, useNavigate } from '@tanstack/react-router'
import IndicativeMineralPrices from '../components/IndicativeMineralPrices'
import type { MarketTerminalView } from '../components/MineralPricesBoard'
import TierAccessGate, { AuthRequiredGate } from '../components/TierAccessGate'
import { useI18n } from '../i18n'
import { useAuthState } from '../lib/supabaseAuth'
import { useSubscription } from '../lib/subscriptions'

export const Route = createFileRoute('/markets')({
  validateSearch: (
    s: Record<string, unknown>,
  ): { view?: MarketTerminalView; symbol?: string } => ({
    view:
      s.view === 'spot' || s.view === 'trend' || s.view === 'matrix'
        ? s.view
        : undefined,
    symbol:
      typeof s.symbol === 'string' && s.symbol.trim()
        ? s.symbol.trim().toUpperCase()
        : undefined,
  }),
  component: MarketsPageComponent,
})

const MineralValuationSection = memo(function MineralValuationSection({
  language,
}: {
  language: string
}) {
  const ui = (en: string, sw: string, es: string) =>
    language === 'sw' ? sw : language === 'es' ? es : en

  const tiers = [
    {
      numeral: '01',
      title: ui(
        'Global Spot Reference',
        'Rejea ya Soko la Dunia',
        'Referencia Spot Global',
      ),
      description: ui(
        'Reflects international refined bullion and LME Grade-A cathode benchmarks (LBMA London Gold/Silver Fix, LME Copper/Tin/Nickel, and FOB Dar es Salaam industrial mineral indices).',
        'Inaakisi viwango vya kimataifa vya dhahabu na fedha (LBMA London) pamoja na shaba, bati na nikeli (LME) na bei za FOB Dar es Salaam kwa madini ya viwandani.',
        'Refleja las referencias internacionales de lingotes refinados LBMA y cátodos Grado A de la LME, además de índices FOB Dar es Salaam.',
      ),
    },
    {
      numeral: '02',
      title: ui(
        'Mineral Market Benchmark',
        'Bei ya Soko la Madini',
        'Referencia del Mercado Mineral',
      ),
      description: ui(
        'Indicative regional trading benchmark at licensed Mineral Markets across Geita, Mwanza, Kahama, Chunya, and Mererani, accounting for statutory royalty (6% metallic / 3% industrial) and 1% clearing inspection fee.',
        'Bei elekezi katika Masoko ya Madini yaliyosajiliwa Geita, Mwanza, Kahama, Chunya na Mererani baada ya kuzingatia mrabaha wa kisheria (6% metali/vito, 3% viwandani) na ada ya ukaguzi ya 1%.',
        'Referencia comercial regional en los Mercados de Minerales autorizados en Geita, Mwanza, Kahama, Chunya y Mererani, descontando regalías legales (6% / 3%) y 1% de inspección.',
      ),
    },
    {
      numeral: '03',
      title: ui(
        'Buying Centre Price',
        'Bei ya Kituo cha Ununuzi',
        'Precio en Centro de Compra',
      ),
      description: ui(
        'Operational commercial threshold for artisanal and small-scale miners (PML holders) selling unrefined doré or concentrate at licensed regional buying centres prior to smelting and refining.',
        'Kiwango cha kibiashara kwa wachimbaji wadogo (wenye leseni za PML) wanaouza madini ghafi katika vituo vya ununuzi vilivyoidhinishwa kabla ya uchenjuaji.',
        'Umbral comercial operativo para mineros artesanales y de pequeña escala (titulares de PML) en centros de compra regionales autorizados.',
      ),
    },
  ]

  return (
    <section className="border-t border-[#E4DDD0] bg-[#F3EFE6] px-4 py-14 text-[#1C1917] sm:px-6 lg:px-8 lg:py-16 xl:px-10">
      <div className="mx-auto w-full max-w-[1920px]">
        <div className="mb-10 max-w-2xl">
          <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
            {ui('Pricing Architecture', 'Mfumo wa Bei Elekezi', 'Arquitectura de Precios')}
          </p>
          <h2 className="mt-2.5 font-display text-3xl font-light leading-[1.08] text-[#1C1917] md:text-4xl">
            {language === 'sw' ? (
              <>
                Jinsi <em className="italic text-[#B85D19]">uthamini wa madini</em> unavyofanya
                kazi
              </>
            ) : language === 'es' ? (
              <>
                Cómo funciona la{' '}
                <em className="italic text-[#B85D19]">valoración mineral</em>
              </>
            ) : (
              <>
                How <em className="italic text-[#B85D19]">mineral valuation</em> works
              </>
            )}
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
            {ui(
              'Every benchmark row on MineConnect aligns global spot exchange parity with statutory Tanzanian trading floors across your selected display currency.',
              'Kila safu ya bei kwenye MineConnect inaoanisha soko la kimataifa na masoko rasmi ya madini nchini Tanzania kwa sarafu uliyochagua.',
              'Cada fila de referencia en MineConnect alinea la paridad internacional con los mercados oficiales de Tanzania en su divisa seleccionada.',
            )}
          </p>
        </div>

        <div className="grid grid-cols-1 gap-6 md:grid-cols-3">
          {tiers.map((tier) => (
            <article
              key={tier.numeral}
              className="flex flex-col rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 transition hover:border-[#B85D19]/50 sm:p-7"
            >
              <div className="border-b border-[#E6DFD3] pb-4">
                <span className="font-display text-3xl font-light leading-none text-[#B85D19] tabular-nums">
                  {tier.numeral}
                </span>
              </div>
              <h3 className="mt-4 font-display text-2xl font-medium leading-snug text-[#1C1917]">
                {tier.title}
              </h3>
              <p className="mt-2.5 text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                {tier.description}
              </p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
})

function MarketsPageComponent() {
  const { lang } = useI18n()
  const navigate = useNavigate()
  const { view, symbol } = Route.useSearch()
  const { session, isAdmin, loading: authLoading } = useAuthState()
  const {
    canAccessMarkets,
    accountState,
    loading: subLoading,
  } = useSubscription()

  const activeView: MarketTerminalView = view ?? 'spot'

  const handleViewChange = useCallback(
    (nextView: MarketTerminalView, nextSymbol?: string) => {
      void navigate({
        to: '/markets',
        search: {
          view: nextView,
          symbol: nextView === 'trend' ? (nextSymbol ?? symbol) : undefined,
        },
      })
    },
    [navigate, symbol],
  )

  // Strict authentication + subscription tier enforcement:
  // 1) Unauthenticated visitors must sign in or create an account before accessing Markets.
  // 2) Signed-in members require Operator Pro or Institutional / JV Desk (or Admin).
  if (authLoading || (session && subLoading)) {
    return (
      <div
        data-language={lang}
        className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917]"
      >
        <div className="mx-auto w-full max-w-[1920px] px-4 py-10 sm:px-6 lg:px-8 xl:px-10">
          <div className="mx-auto h-72 max-w-3xl animate-pulse rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]" />
        </div>
      </div>
    )
  }

  if (!session) {
    return <AuthRequiredGate feature="markets" nextPath="/markets" />
  }

  if (!isAdmin && !canAccessMarkets) {
    return <TierAccessGate feature="markets" accountState={accountState} />
  }

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]"
    >
      <IndicativeMineralPrices
        showHeaderCta={false}
        activeView={activeView}
        initialSymbol={symbol}
        onViewChange={handleViewChange}
      />

      <MineralValuationSection language={lang} />
    </div>
  )
}
