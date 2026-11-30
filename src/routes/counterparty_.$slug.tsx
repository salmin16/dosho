import { useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowLeft,
  ArrowRight,
  Calendar,
  Check,
  Compass,
  Copy,
  MapPin,
  ShieldOff,
  Wrench,
} from 'lucide-react'
import CounterpartyAlertButton from '../components/CounterpartyAlertButton'
import TenementDossierGate from '../components/TenementDossierGate'
import {
  VerificationLimitsNotice,
  VerifiedCounterpartyBadge,
} from '../components/VerificationBadge'
import { useI18n } from '../i18n'
import {
  buildLiveOpportunityDossier,
  buildLiveServiceDossier,
  buildProjectDossier,
  buildServiceProviderDossier,
  type CounterpartyDossierData,
} from '../lib/counterpartyDossier'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import {
  buildPublicCounterpartyUrl,
  copyTextToClipboard,
  fetchPublicCounterpartyProfile,
  type PublicCounterpartyProfile,
} from '../lib/publicCounterparty'
import { formatServiceCategory } from '../lib/serviceCategories'

export const Route = createFileRoute('/counterparty_/$slug')({
  head: () => ({
    meta: [{ title: 'Verified Counterparty Profile — MineConnect' }],
  }),
  component: PublicCounterpartyProfilePage,
})

type ActiveListingTab = 'all' | 'opportunities' | 'services'

function PublicCounterpartyProfilePage() {
  const { slug } = Route.useParams()
  const { lang } = useI18n()
  const ui = (en: string, sw: string, es: string) =>
    lang === 'sw' ? sw : lang === 'es' ? es : en

  const [profile, setProfile] = useState<PublicCounterpartyProfile | null>(null)
  const [loading, setLoading] = useState(true)
  const [copied, setCopied] = useState(false)
  const [listingTab, setListingTab] = useState<ActiveListingTab>('all')
  const [activeDossier, setActiveDossier] = useState<CounterpartyDossierData | null>(null)

  useEffect(() => {
    let active = true
    setLoading(true)
    setListingTab('all')
    setActiveDossier(null)

    void fetchPublicCounterpartyProfile(slug)
      .then((resolved) => {
        if (!active) return
        setProfile(resolved)
        if (resolved && typeof document !== 'undefined') {
          document.title = `${resolved.displayName} — Verified Counterparty · MineConnect`
        }
        // Canonicalize address bar if reached via UUID or non-normalized slug
        if (
          resolved &&
          resolved.slug &&
          resolved.slug.toLowerCase() !== slug.trim().toLowerCase() &&
          typeof window !== 'undefined' &&
          window.history?.replaceState
        ) {
          window.history.replaceState(
            window.history.state,
            '',
            `/counterparty/${encodeURIComponent(resolved.slug)}`,
          )
        }
      })
      .finally(() => {
        if (active) setLoading(false)
      })

    return () => {
      active = false
    }
  }, [slug])

  useEffect(() => {
    if (!copied) return
    const timer = window.setTimeout(() => setCopied(false), 2500)
    return () => window.clearTimeout(timer)
  }, [copied])

  const totalOpportunities = useMemo(
    () =>
      (profile?.opportunities.length ?? 0) + (profile?.curatedProjects.length ?? 0),
    [profile],
  )
  const totalServices = useMemo(
    () =>
      (profile?.services.length ?? 0) + (profile?.curatedServices.length ?? 0),
    [profile],
  )
  const totalActiveListings = totalOpportunities + totalServices

  const handleCopyProfileLink = async () => {
    if (!profile) return
    const url = buildPublicCounterpartyUrl(profile.slug)
    const ok = await copyTextToClipboard(url)
    if (ok) {
      setCopied(true)
    }
  }

  if (loading) {
    return (
      <div className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 xl:px-10">
          <div className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 sm:p-10">
            <div className="h-4 w-44 animate-pulse rounded bg-[#E6DFD3]" />
            <div className="mt-4 h-9 w-80 max-w-full animate-pulse rounded bg-[#E6DFD3]" />
            <div className="mt-3 h-4 w-2/3 animate-pulse rounded bg-[#EFEAE0]" />
          </div>
        </div>
      </div>
    )
  }

  if (!profile) {
    return (
      <div className="min-h-[100dvh] bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-16 sm:px-6 lg:px-8 lg:py-24 xl:px-10">
          <section className="mx-auto max-w-2xl rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-8 text-center sm:p-12">
            <span className="mx-auto inline-flex h-12 w-12 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#B85D19]">
              <ShieldOff size={22} />
            </span>
            <h1 className="mt-5 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
              {ui(
                'Counterparty profile unavailable',
                'Wasifu wa Mshirika Haupatikani',
                'Perfil de contraparte no disponible',
              )}
            </h1>
            <p className="mx-auto mt-3 max-w-lg font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
              {ui(
                'This public profile link is not available. Only approved Verified Counterparty accounts have public profiles on MineConnect.',
                'Kiungo hiki cha wasifu wa umma hakipatikani. Akaunti zilizothibitishwa pekee ndizo zenye wasifu wa umma kwenye MineConnect.',
                'Este enlace de perfil público no está disponible. Solo las cuentas verificadas aprobadas tienen perfiles públicos en MineConnect.',
              )}
            </p>
            <div className="mt-7 flex flex-wrap items-center justify-center gap-3">
              <Link
                to="/opportunities"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
              >
                <Compass size={15} />
                <span>{ui('Explore Opportunities', 'Chunguza Fursa', 'Explorar Oportunidades')}</span>
              </Link>
              <Link
                to="/services"
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
              >
                <Wrench size={15} />
                <span>{ui('Explore Services', 'Chunguza Huduma', 'Explorar Servicios')}</span>
              </Link>
            </div>
          </section>
        </div>
      </div>
    )
  }

  const showBothTabs = totalOpportunities > 0 && totalServices > 0
  const showOpportunities = listingTab === 'all' || listingTab === 'opportunities'
  const showServices = listingTab === 'all' || listingTab === 'services'

  return (
    <div
      data-language={lang}
      className="min-h-[100dvh] bg-[#F3EFE6] pb-20 pt-[72px] text-[#1C1917]"
    >
      <div className="mx-auto w-full max-w-[1920px] px-4 py-8 sm:px-6 lg:px-8 lg:py-12 xl:px-10">
        {/* Clean Back Navigation */}
        <nav
          aria-label="Breadcrumb"
          className="mb-6 flex flex-wrap items-center gap-4 font-sans text-xs font-medium text-[#57534E]"
        >
          <Link
            to="/opportunities"
            className="inline-flex items-center gap-1.5 text-[#1C1917] transition hover:text-[#B85D19]"
          >
            <ArrowLeft size={14} />
            <span>{ui('Opportunities', 'Fursa za Madini', 'Oportunidades')}</span>
          </Link>
          <span aria-hidden="true" className="text-[#D6CEC0]">
            /
          </span>
          <Link
            to="/services"
            className="transition hover:text-[#B85D19]"
          >
            {ui('Technical Services', 'Huduma za Kiufundi', 'Servicios Técnicos')}
          </Link>
        </nav>

        {/* Verified Counterparty Public Header Card */}
        <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8 lg:p-10">
          {/* Clean Top Standing Line — Green Verified Counterparty pill + Applicant Type */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E6DFD3] pb-5">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <VerifiedCounterpartyBadge size="sm" />
              <p className="font-sans text-sm font-medium text-[#3F3F46]">
                {profile.applicantTypeLabel}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleCopyProfileLink()}
                className={`inline-flex min-h-[38px] items-center gap-1.5 rounded-full border px-4 py-1.5 font-sans text-xs font-semibold transition ${
                  copied
                    ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                    : 'border-[#DDD4C4] bg-white text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                }`}
              >
                {copied ? (
                  <>
                    <Check size={13} className="shrink-0" />
                    <span>{ui('Copied', 'Imenakiliwa', 'Copiado')}</span>
                  </>
                ) : (
                  <>
                    <Copy size={13} className="shrink-0 text-[#B85D19]" />
                    <span>
                      {ui('Copy Profile Link', 'Nakili Kiungo cha Wasifu', 'Copiar Enlace')}
                    </span>
                  </>
                )}
              </button>

              <CounterpartyAlertButton
                counterpartyId={profile.counterpartyId}
                counterpartyName={profile.displayName}
                counterpartyRole={profile.applicantTypeLabel}
                counterpartyKind={profile.applicantType}
                size="md"
                alignMenu="right"
              />
            </div>
          </div>

          {/* Display Name & Summary */}
          <div className="mt-6 max-w-4xl">
            <h1 className="font-display text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] sm:text-4xl lg:text-5xl">
              {profile.displayName}
            </h1>
            {profile.summary && (
              <p className="mt-3 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                {profile.summary}
              </p>
            )}
          </div>

          {/* Public Operating Footprint & Disciplines */}
          <dl className="mt-7 grid grid-cols-1 gap-6 border-t border-[#E6DFD3] pt-6 md:grid-cols-3">
            <div>
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui(
                  'Operating Areas (Mkoa / Wilaya)',
                  'Maeneo ya Uendeshaji (Mkoa / Wilaya)',
                  'Áreas Operativas (Región / Distrito)',
                )}
              </dt>
              <dd className="mt-2.5 flex flex-wrap gap-1.5">
                {profile.operatingAreas.length > 0 ? (
                  profile.operatingAreas.map((area) => (
                    <span
                      key={`${area.region}-${area.district ?? ''}`}
                      className="inline-flex items-center gap-1 rounded-full border border-[#DDD4C4] bg-white px-2.5 py-1 font-sans text-xs font-medium text-[#1C1917]"
                    >
                      <MapPin size={11} className="shrink-0 text-[#B85D19]" />
                      <span>
                        {area.district ? `${area.district}, ${area.region}` : area.region}
                      </span>
                    </span>
                  ))
                ) : (
                  <span className="font-sans text-sm text-[#57534E]">
                    {ui('Tanzania Operations', 'Tanzania', 'Tanzania')}
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui(
                  'Disciplines & Focus',
                  'Sekta na Utaalamu',
                  'Disciplinas y Enfoque',
                )}
              </dt>
              <dd className="mt-2.5 flex flex-wrap gap-1.5">
                {profile.disciplines.length > 0 ? (
                  profile.disciplines.map((disc) => (
                    <span
                      key={disc}
                      className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-1 font-sans text-xs font-medium text-[#1C1917]"
                    >
                      {disc}
                    </span>
                  ))
                ) : (
                  <span className="font-sans text-sm text-[#57534E]">
                    {profile.applicantTypeLabel}
                  </span>
                )}
              </dd>
            </div>

            <div>
              <dt className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui(
                  'Public Activity',
                  'Machapisho ya Umma',
                  'Actividad Pública',
                )}
              </dt>
              <dd className="mt-2.5 space-y-1 font-sans text-sm text-[#3F3F46] tabular-nums">
                <p className="font-semibold text-[#1C1917]">
                  {totalActiveListings}{' '}
                  {totalActiveListings === 1
                    ? ui('active public listing', 'tangazo hai la umma', 'listado público activo')
                    : ui('active public listings', 'matangazo hai ya umma', 'listados públicos activos')}
                </p>
                <p className="text-xs text-[#57534E]">
                  {totalOpportunities}{' '}
                  {totalOpportunities === 1 ? 'Opportunity' : 'Opportunities'} ·{' '}
                  {totalServices}{' '}
                  {totalServices === 1 ? 'Technical Service' : 'Technical Services'}
                </p>
              </dd>
            </div>
          </dl>

          <div className="mt-6 border-t border-[#E6DFD3] pt-5">
            <VerificationLimitsNotice compact />
          </div>
        </section>

        {/* Active Public Listings Section */}
        <section className="mt-8 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
          <div className="flex flex-col justify-between gap-4 border-b border-[#E6DFD3] pb-5 sm:flex-row sm:items-end">
            <div>
              <p className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                {ui('Published Listings', 'Matangazo Yaliyochapishwa', 'Listados Publicados')}
              </p>
              <h2 className="mt-1.5 font-display text-2xl font-light text-[#1C1917] sm:text-3xl">
                {ui(
                  'Active Opportunities & Technical Services',
                  'Fursa na Huduma za Kiufundi Zinazoendelea',
                  'Oportunidades y Servicios Técnicos Activos',
                )}
              </h2>
            </div>

            {showBothTabs && (
              <div
                role="tablist"
                aria-label="Filter counterparty listings"
                className="flex flex-wrap items-center gap-2"
              >
                {(
                  [
                    ['all', `All (${totalActiveListings})`],
                    ['opportunities', `Opportunities (${totalOpportunities})`],
                    ['services', `Services (${totalServices})`],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={listingTab === key}
                    onClick={() => setListingTab(key)}
                    className={`min-h-[36px] rounded-full border px-3.5 py-1 font-sans text-xs font-semibold transition ${
                      listingTab === key
                        ? 'border-[#1C1917] bg-[#1C1917] text-[#FAF8F5]'
                        : 'border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#B85D19] hover:text-[#1C1917]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {totalActiveListings === 0 ? (
            <div className="mt-6 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-6 py-12 text-center">
              <h3 className="font-display text-2xl font-light text-[#1C1917]">
                {ui(
                  'No active public listings right now',
                  'Hakuna matangazo hai ya umma kwa sasa',
                  'No hay listados públicos activos por ahora',
                )}
              </h3>
              <p className="mx-auto mt-2 max-w-md font-sans text-sm text-[#57534E]">
                {ui(
                  'Follow this Verified Counterparty above to receive workspace alerts when new opportunities or technical services are published.',
                  'Fuata mshirika huyu aliyethibitishwa hapo juu ili kupata taarifa pindi fursa au huduma mpya zitakapochapishwa.',
                  'Siga a esta contraparte verificada arriba para recibir alertas cuando publique nuevas oportunidades o servicios.',
                )}
              </p>
            </div>
          ) : (
            <div className="mt-6 space-y-8">
              {/* Public Opportunities */}
              {showOpportunities && totalOpportunities > 0 && (
                <div>
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#57534E]">
                    {ui('Active Opportunities', 'Fursa za Madini', 'Oportunidades Activas')} (
                    {totalOpportunities})
                  </h3>

                  <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {profile.opportunities.map((opp) => {
                      const details = opp.structured_details
                      const regionLabel =
                        details && typeof details.region === 'string' && details.region.trim()
                          ? details.district &&
                            typeof details.district === 'string' &&
                            details.district.trim()
                            ? `${details.district.trim()}, ${details.region.trim()}`
                            : details.region.trim()
                          : opp.location

                      return (
                        <article
                          key={opp.id}
                          className="flex flex-col justify-between rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60"
                        >
                          <div>
                            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                              <span className="font-sans font-semibold text-[#B85D19]">
                                {formatOpportunityCategory(opp)}
                              </span>
                              {opp.reference_code && (
                                <span className="font-mono text-[10.5px] text-[#57534E]">
                                  {opp.reference_code}
                                </span>
                              )}
                            </div>

                            <h4 className="mt-2.5 font-display text-xl font-medium leading-snug text-[#1C1917]">
                              {opp.title}
                            </h4>

                            <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                              <span className="inline-flex items-center gap-1">
                                <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                                <span>{regionLabel}</span>
                              </span>
                              {opp.deadline && (
                                <span className="inline-flex items-center gap-1 tabular-nums">
                                  <Calendar size={12} className="shrink-0 text-[#B85D19]" />
                                  <span>Deadline {opp.deadline}</span>
                                </span>
                              )}
                            </div>

                            <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                              {opp.description}
                            </p>
                          </div>

                          <div className="mt-5 border-t border-[#EFEAE0] pt-3.5">
                            <button
                              type="button"
                              onClick={() => setActiveDossier(buildLiveOpportunityDossier(opp))}
                              className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                            >
                              <span>
                                {ui(
                                  'Inspect Opportunity & Dossier',
                                  'Kagua Fursa na Faili',
                                  'Ver Oportunidad y Expediente',
                                )}
                              </span>
                              <ArrowRight size={13} />
                            </button>
                          </div>
                        </article>
                      )
                    })}

                    {profile.curatedProjects.map((proj) => (
                      <article
                        key={proj.id}
                        className="flex flex-col justify-between rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {proj.minerals.join(' · ')}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#57534E]">
                              {proj.id}
                            </span>
                          </div>

                          <h4 className="mt-2.5 font-display text-xl font-medium leading-snug text-[#1C1917]">
                            {proj.title}
                          </h4>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                              <span>
                                {proj.district}, {proj.region}
                              </span>
                            </span>
                            <span className="font-mono text-[10.5px] uppercase text-[#57534E]">
                              {proj.licence.type} · {proj.stage}
                            </span>
                          </div>

                          <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                            {proj.summary}
                          </p>
                        </div>

                        <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE0] pt-3.5">
                          <Link
                            to="/opportunities/$projectId"
                            params={{ projectId: proj.id }}
                            className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                          >
                            <span>View Opportunity Details</span>
                            <ArrowRight size={13} />
                          </Link>
                          <button
                            type="button"
                            onClick={() => setActiveDossier(buildProjectDossier(proj))}
                            className="font-sans text-xs font-medium text-[#57534E] transition hover:text-[#1C1917]"
                          >
                            Dossier
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}

              {/* Public Technical Services */}
              {showServices && totalServices > 0 && (
                <div>
                  <h3 className="font-mono text-[11px] font-semibold uppercase tracking-[0.14em] text-[#57534E]">
                    {ui('Active Technical Services', 'Huduma za Kiufundi', 'Servicios Técnicos Activos')}{' '}
                    ({totalServices})
                  </h3>

                  <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
                    {profile.services.map((srv) => (
                      <article
                        key={srv.id}
                        className="flex flex-col justify-between rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {formatServiceCategory(srv)}
                            </span>
                            {srv.reference_code && (
                              <span className="font-mono text-[10.5px] text-[#57534E]">
                                {srv.reference_code}
                              </span>
                            )}
                          </div>

                          <h4 className="mt-2.5 font-display text-xl font-medium leading-snug text-[#1C1917]">
                            {srv.service_name}
                          </h4>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                              <span>{srv.regional_coverage}</span>
                            </span>
                            {srv.rate_or_pricing_model && (
                              <span className="font-sans text-xs text-[#57534E]">
                                {srv.rate_or_pricing_model}
                              </span>
                            )}
                          </div>

                          <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                            {srv.scope_description}
                          </p>
                        </div>

                        <div className="mt-5 border-t border-[#EFEAE0] pt-3.5">
                          <button
                            type="button"
                            onClick={() => setActiveDossier(buildLiveServiceDossier(srv))}
                            className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                          >
                            <span>
                              {ui(
                                'Inspect Service & Dossier',
                                'Kagua Huduma na Faili',
                                'Ver Servicio y Expediente',
                              )}
                            </span>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      </article>
                    ))}

                    {profile.curatedServices.map((sp) => (
                      <article
                        key={sp.id}
                        className="flex flex-col justify-between rounded-xl border border-[#DDD4C4] bg-white p-5 transition hover:border-[#B85D19]/60"
                      >
                        <div>
                          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                            <span className="font-sans font-semibold text-[#B85D19]">
                              {sp.category}
                            </span>
                            <span className="font-mono text-[10.5px] uppercase text-[#57534E]">
                              {sp.id}
                            </span>
                          </div>

                          <h4 className="mt-2.5 font-display text-xl font-medium leading-snug text-[#1C1917]">
                            {sp.name}
                          </h4>

                          <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#57534E]">
                            <span className="inline-flex items-center gap-1">
                              <MapPin size={12} className="shrink-0 text-[#B85D19]" />
                              <span>
                                {sp.location}
                                {sp.nationwide ? ' · Nationwide' : ''}
                              </span>
                            </span>
                          </div>

                          <p className="mt-3 line-clamp-3 font-sans text-sm leading-relaxed text-[#3F3F46]">
                            {sp.summary}
                          </p>

                          {sp.services.length > 0 && (
                            <p className="mt-2.5 font-sans text-xs text-[#57534E]">
                              {sp.services.join(' · ')}
                            </p>
                          )}
                        </div>

                        <div className="mt-5 border-t border-[#EFEAE0] pt-3.5">
                          <button
                            type="button"
                            onClick={() => setActiveDossier(buildServiceProviderDossier(sp))}
                            className="inline-flex items-center gap-1.5 font-sans text-xs font-semibold text-[#B85D19] transition hover:text-[#9E4D12]"
                          >
                            <span>Inspect Service &amp; Dossier</span>
                            <ArrowRight size={13} />
                          </button>
                        </div>
                      </article>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Subscription-Gated Listing Dossier Modal (strictly RLS-protected) */}
      {activeDossier && (
        <TenementDossierGate
          dossier={activeDossier}
          variant="modal"
          onClose={() => setActiveDossier(null)}
        />
      )}
    </div>
  )
}
