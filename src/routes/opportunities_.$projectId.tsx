import { createFileRoute, Link, notFound } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import {
  ArrowLeft,
  Bookmark,
  BookmarkCheck,
  Check,
  CircleSlash,
  FileText,
  Flag,
  Lock,
  MapPin,
  MessageSquareText,
  Microscope,
  Route as RouteIcon,
  ShieldCheck,
  Unlock,
  Droplets,
  Zap,
  X,
  CheckCircle2,
} from 'lucide-react'
import { PROJECTS, formatUsd, getProject, type Project } from '../data/fixtures'
import { img } from '../lib/img'
import { useSavedProjects } from '../lib/saved'
import { useI18n } from '../i18n'
import { VerifiedCounterpartyBadge } from '../components/VerificationBadge'
import ProjectCard from '../components/ProjectCard'
import TanzaniaMap from '../components/TanzaniaMap'
import TenementDossierGate from '../components/TenementDossierGate'
import UpgradeRequiredGate from '../components/UpgradeRequiredGate'
import { buildProjectDossier } from '../lib/counterpartyDossier'
import { useSubscription } from '../lib/subscriptions'

export const Route = createFileRoute('/opportunities_/$projectId')({
  loader: ({ params }) => {
    const project = getProject(params.projectId)
    if (!project) throw notFound()
    return { project }
  },
  head: ({ loaderData }) => ({
    meta: [
      { title: loaderData ? `${loaderData.project.title} — MineConnect` : 'Project — MineConnect' },
      { name: 'description', content: loaderData?.project.summary ?? '' },
    ],
  }),
  notFoundComponent: NotFoundProject,
  component: ProjectDetail,
})

function NotFoundProject() {
  const { t } = useI18n()
  return (
    <div className="mx-auto max-w-xl px-5 pb-32 pt-48 text-center">
      <h1 className="font-display text-5xl font-light">{t('detail.notFoundTitle')}</h1>
      <p className="mt-4 text-stone">{t('detail.notFoundBody')}</p>
      <Link to="/opportunities" className="btn-primary mt-8">
        {t('detail.browseOpportunities')}
      </Link>
    </div>
  )
}

type Modal = null | 'enquiry' | 'diligence' | 'report'

function ProjectDetail() {
  const { project: rawProject } = Route.useLoaderData()
  const { t, tv, localizeProject, formatDate } = useI18n()
  const p = localizeProject(rawProject)
  const { isSaved, toggle } = useSavedProjects()
  const {
    plan,
    planId,
    accountState,
    entitlements,
    isPaidActive,
    canSubmitRfq,
    canAccessDataRoom,
  } = useSubscription()
  const [modal, setModal] = useState<Modal>(null)
  const [upgradePrompt, setUpgradePrompt] = useState<{
    requiredPlan: 'pro' | 'enterprise'
    title: string
    reason: string
    quotaSummary?: string
  } | null>(null)
  const saved = isSaved(p.id)
  const projectDossier = buildProjectDossier(p)
  const hasDossierUnlocked = isPaidActive || canAccessDataRoom
  const canRequestInfoOrQuote = isPaidActive && canSubmitRfq

  const handleRequestInformationClick = () => {
    if (!isPaidActive) {
      setUpgradePrompt({
        requiredPlan: 'pro',
        title:
          accountState === 'dormant'
            ? 'Renew Operator Pro to Request Information and Quotes'
            : 'Upgrade to Operator Pro to Request Information and Quotes',
        reason:
          accountState === 'dormant'
            ? 'Your account is currently Dormant (view-only mode with 0 quote or information requests). Renew Operator Pro in 2 steps to unlock 25 monthly requests, full tenement dossiers, and direct counterparty contacts.'
            : 'Explorer (Free) and guest visitors are strictly view-only (0 quote, information, or due-diligence requests). Upgrade to Operator Pro to contact project owners, unlock tenement dossiers, and submit up to 25 monthly requests.',
        quotaSummary: '0 / 0 Requests (View-Only)',
      })
      return
    }
    if (!canSubmitRfq) {
      setUpgradePrompt({
        requiredPlan: 'enterprise',
        title: 'Monthly Request Limit Reached — Upgrade to Institutional / JV Desk',
        reason:
          'You have used all 25 monthly quote and information requests on Operator Pro. Upgrade to Institutional / JV Desk for unlimited requests and full NDA Data Room access.',
        quotaSummary: `${entitlements.monthly_rfqs_count} / ${entitlements.max_monthly_rfqs} Monthly RFQs`,
      })
      return
    }
    setModal('enquiry')
  }

  const handleRequestDiligenceClick = () => {
    if (!isPaidActive) {
      setUpgradePrompt({
        requiredPlan: 'pro',
        title:
          accountState === 'dormant'
            ? 'Renew Operator Pro to Request Due Diligence'
            : 'Upgrade to Operator Pro to Request Due Diligence',
        reason:
          accountState === 'dormant'
            ? 'Your account is currently Dormant (view-only mode). Renew Operator Pro or Institutional / JV Desk to unlock tenement due-diligence dossiers, direct contacts, and formal diligence requests.'
            : 'Explorer (Free) and guest visitors are strictly view-only and cannot submit due-diligence requests. Upgrade to Operator Pro to unlock tenement dossiers, direct contacts, and diligence workflows.',
        quotaSummary: '0 / 0 Requests (View-Only)',
      })
      return
    }
    if (!canAccessDataRoom) {
      setUpgradePrompt({
        requiredPlan: 'enterprise',
        title: 'Institutional / JV Desk Required for Full NDA Due Diligence Pack',
        reason: `Requesting formal NDA Data Room due-diligence packages for ${p.id} requires an active Institutional / JV Desk subscription.`,
        quotaSummary: `Current Tier: ${planId === 'pro' ? 'Operator Pro' : plan.name}`,
      })
      return
    }
    setModal('diligence')
  }
  const related = PROJECTS.filter(
    (x) => x.id !== p.id && (x.minerals.some((m) => p.minerals.includes(m)) || x.region === p.region),
  ).slice(0, 3)

  return (
    <div className="w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
      {/* Banner */}
      <section className="grain relative isolate overflow-hidden bg-ink text-paper">
        <img src={img(p.image, 1600)} alt="" className="absolute inset-0 -z-10 h-full w-full object-cover opacity-40" />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-ink via-ink/85 to-ink/30" />
        <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 pb-12 pt-8 sm:px-6 sm:pb-14 sm:pt-10 lg:px-10">
          <Link to="/opportunities" className="inline-flex items-center gap-1.5 text-sm text-paper/60 hover:text-paper">
            <ArrowLeft size={15} /> {t('detail.allOpportunities')}
          </Link>
          <div className="mt-8 flex w-full max-w-full flex-wrap items-center gap-2 sm:mt-10">
            <span className="font-mono text-xs tracking-[0.14em] text-paper/50">{p.id}</span>
            <span className="text-paper/30">·</span>
            {p.minerals.map((m) => (
              <span key={m} className="rounded-full bg-gold px-2.5 py-1 font-mono text-[10px] uppercase tracking-wider text-ink">
                {tv(m)}
              </span>
            ))}
            <VerifiedCounterpartyBadge size="md" />
          </div>
          <h1 className="font-display mt-5 max-w-4xl break-words text-3xl font-light leading-[1.06] sm:text-4xl md:text-6xl">{p.title}</h1>
          <div className="mt-5 flex flex-wrap gap-x-6 gap-y-2.5 text-sm text-paper/75 sm:mt-6 sm:gap-x-8">
            <span className="flex min-w-0 items-center gap-1.5 break-words">
              <MapPin size={15} className="shrink-0 text-gold" /> {p.district}, {t('detail.regionSuffix', { region: p.region })}
            </span>
            <span>{tv(p.type)}</span>
            <span>{tv(p.stage)}</span>
            <span>{t('detail.updatedOn', { date: formatDate(p.updatedOn) })}</span>
          </div>
          <div className="mt-7 flex w-full max-w-3xl min-w-0 items-start gap-3 rounded-lg border border-gold/30 bg-gold/10 px-4 py-3 text-sm text-paper/90 sm:mt-8 sm:inline-flex sm:w-auto">
            <RouteIcon size={16} className="mt-0.5 shrink-0 text-gold" />
            <span className="min-w-0 break-words">
              <strong className="font-semibold">{t('detail.transactionStatus')}</strong> {p.transactionStatus}
            </span>
          </div>
        </div>
      </section>

      <div className="mx-auto grid w-full max-w-[1920px] grid-cols-[minmax(0,1fr)] gap-8 px-4 py-10 sm:px-6 sm:py-14 lg:grid-cols-[minmax(0,1fr)_380px] lg:gap-10 lg:px-10 xl:grid-cols-[minmax(0,1fr)_420px]">
        <div className="w-full max-w-full min-w-0 space-y-12 sm:space-y-14">
          <Section title={t('detail.projectSummary')}>
            <p className="w-full max-w-full break-words text-[15px] leading-relaxed text-[#1C1917]/85 sm:text-base">{p.summary}</p>
            <ul className="mt-6 grid w-full max-w-full grid-cols-1 gap-3 sm:grid-cols-3">
              {p.highlights.map((h) => (
                <li key={h} className="flex w-full max-w-full min-w-0 items-start gap-2.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 text-sm leading-relaxed text-[#1C1917]">
                  <Check size={16} className="mt-0.5 shrink-0 text-[#2F5C43]" />
                  <span className="min-w-0 flex-1 break-words">{h}</span>
                </li>
              ))}
            </ul>
          </Section>

          {/* Dedicated Paid-Entitled Tenement & Due-Diligence Dossier + Direct Counterparty Contact */}
          <TenementDossierGate
            variant="section"
            dossier={projectDossier}
            onTriggerRfq={handleRequestInformationClick}
            rfqButtonLabel="One-Tap Request Quote / Enquiry"
          />

          <Section title={t('detail.licenceInfo')}>
            <dl className="grid w-full max-w-full grid-cols-1 overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] sm:grid-cols-3">
              {[
                [t('detail.rightType'), tv(p.licence.type), false],
                [t('detail.reference'), p.licence.reference, true],
                [t('detail.status'), tv(p.licence.status), false],
                [t('detail.issued'), formatDate(p.licence.issued), false],
                [t('detail.expires'), formatDate(p.licence.expires), false],
                [t('detail.area'), `${p.areaHa.toLocaleString()} ha`, false],
              ].map(([k, v, isMono]) => (
                <div key={String(k)} className="min-w-0 border-b border-[#E6DFD3] bg-[#FAF8F5] p-4 sm:border-r sm:p-5 sm:[&:nth-child(3n)]:border-r-0">
                  <dt className="label !mb-1">{k}</dt>
                  <dd className={`break-words font-medium text-[#1C1917] ${isMono ? 'font-mono text-sm' : ''}`}>{v}</dd>
                </div>
              ))}
            </dl>
            <p className="mt-3 break-words text-xs text-[#57534E]">{t('detail.licenceNote')}</p>
          </Section>

          <Section title={t('detail.technicalEvidence')}>
            <div className="grid w-full max-w-full grid-cols-1 gap-3 sm:grid-cols-2">
              {p.evidence.map((e) => (
                <div key={e.label} className="flex w-full max-w-full min-w-0 gap-3.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 sm:gap-4 sm:p-5">
                  <Microscope size={20} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <div className="min-w-0 flex-1">
                    <div className="label !mb-1">{e.label}</div>
                    <p className="break-words text-sm leading-relaxed text-[#1C1917]/85">{e.detail}</p>
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section title={t('detail.infrastructure')}>
            <div className="grid w-full max-w-full grid-cols-1 gap-3 sm:grid-cols-3">
              {[
                [RouteIcon, t('detail.access'), p.infrastructure.access],
                [Zap, t('detail.power'), p.infrastructure.power],
                [Droplets, t('detail.water'), p.infrastructure.water],
              ].map(([Icon, k, v]) => {
                const I = Icon as typeof Zap
                return (
                  <div key={k as string} className="w-full max-w-full min-w-0 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 sm:p-5">
                    <I size={18} className="text-[#B85D19]" />
                    <div className="label mt-4 !mb-1">{k as string}</div>
                    <p className="break-words text-sm leading-relaxed text-[#1C1917]/85">{v as string}</p>
                  </div>
                )
              })}
            </div>
          </Section>

          <Section title={t('detail.location')}>
            <div className="grid w-full max-w-full grid-cols-1 items-center gap-6 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 sm:grid-cols-[minmax(0,1.2fr)_minmax(0,0.9fr)] sm:p-5">
              <div className="w-full max-w-full min-w-0 overflow-hidden">
                <TanzaniaMap
                  projects={[p]}
                  selectedId={p.id}
                  selectedRegion={p.region}
                  variant="dark"
                  className="w-full"
                  heightClass="h-[320px] sm:h-[360px]"
                />
              </div>
              <div className="min-w-0 text-sm">
                <p className="font-display break-words text-2xl text-[#1C1917]">
                  {p.district}, {p.region}
                </p>
                <p className="mt-2 break-words leading-relaxed text-[#57534E]">
                  {t('detail.locationDisclosurePre')}{' '}
                  <strong className="text-[#1C1917]">{tv(p.locationDisclosure)}</strong>. {t('detail.locationDisclosurePost')}
                </p>
              </div>
            </div>
          </Section>

          <Section title={t('detail.documents')}>
            <ul className="w-full max-w-full divide-y divide-[#E6DFD3] overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5]">
              {p.documents.map((d) => {
                const isRestrictedDoc = d.access !== 'Public'
                const unlocked = !isRestrictedDoc || canAccessDataRoom
                return (
                  <li key={d.name} className="flex w-full max-w-full min-w-0 flex-wrap items-center justify-between gap-3 p-4">
                    <span className="flex min-w-0 flex-1 items-center gap-3">
                      <FileText size={18} className="shrink-0 text-[#57534E]" />
                      <span className="min-w-0 flex-1">
                        <span className="block break-words text-sm font-medium text-[#1C1917]">{d.name}</span>
                        <span className="font-mono text-[11px] text-[#57534E]">{d.kind}</span>
                      </span>
                    </span>
                    {unlocked ? (
                      <button
                        type="button"
                        onClick={handleRequestDiligenceClick}
                        className={`inline-flex shrink-0 items-center gap-1.5 rounded-full px-3 py-1 font-mono text-[10px] uppercase tracking-wider transition ${
                          d.access === 'Public'
                            ? 'bg-moss-light text-moss hover:bg-moss hover:text-paper'
                            : 'border border-moss/35 bg-moss-light text-moss hover:bg-moss hover:text-paper'
                        }`}
                      >
                        <Unlock size={11} /> {d.access === 'Public' ? tv(d.access) : 'Data Room Unlocked'}
                      </button>
                    ) : (
                      <button
                        type="button"
                        onClick={() =>
                          setUpgradePrompt({
                            requiredPlan: isPaidActive ? 'enterprise' : 'pro',
                            title: isPaidActive
                              ? 'Institutional / JV Desk Required for NDA Data Room'
                              : 'Upgrade to Operator Pro to Unlock Dossiers and Requests',
                            reason: isPaidActive
                              ? `Accessing "${d.name}" and restricted NDA Data Room documents requires an active Institutional / JV Desk subscription.`
                              : `Explorer (Free) and Dormant accounts are view-only. Upgrade to Operator Pro to unlock tenement dossiers, direct contacts, and requests (or Institutional / JV Desk for full NDA Data Room documents like "${d.name}").`,
                          })
                        }
                        className="inline-flex shrink-0 items-center gap-1.5 rounded-full bg-ink px-3 py-1 font-mono text-[10px] uppercase tracking-wider text-gold transition hover:bg-ochre hover:text-paper"
                      >
                        <Lock size={11} /> {tv(d.access)} · Unlock
                      </button>
                    )}
                  </li>
                )
              })}
            </ul>
          </Section>

          {/* Verification scope */}
          <Section title={t('detail.verificationScope')}>
            <div className="w-full max-w-full overflow-hidden rounded-xl border border-[#DDD4C4]">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#DDD4C4] bg-[#FAF8F5] p-4 text-[#1C1917] sm:p-5">
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2.5">
                    <div className="font-display break-words text-xl font-medium sm:text-2xl">
                      Verified Counterparty Standing
                    </div>
                    <VerifiedCounterpartyBadge size="sm" />
                  </div>
                  <div className="mt-1 break-words text-sm text-[#57534E]">
                    {t('detail.checkedByOn', { date: formatDate(p.verification.checkedOn), by: p.verification.checkedBy })}
                  </div>
                </div>
                <ShieldCheck size={28} className="shrink-0 text-[#B85D19]" />
              </div>
              <div className="grid grid-cols-1 bg-[#FAF8F5] sm:grid-cols-2">
                <div className="min-w-0 border-b border-[#E6DFD3] p-4 sm:border-b-0 sm:border-r sm:p-5">
                  <div className="label">{t('detail.whatWasChecked')}</div>
                  <ul className="space-y-2 text-sm leading-relaxed">
                    {p.verification.scope.map((s) => (
                      <li key={s} className="flex min-w-0 items-start gap-2">
                        <Check size={16} className="mt-0.5 shrink-0 text-[#2F5C43]" />
                        <span className="min-w-0 flex-1 break-words">{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
                <div className="min-w-0 p-4 sm:p-5">
                  <div className="label">{t('detail.whatWasNotVerified')}</div>
                  <ul className="space-y-2 text-sm leading-relaxed">
                    {p.verification.notVerified.map((s) => (
                      <li key={s} className="flex min-w-0 items-start gap-2">
                        <CircleSlash size={16} className="mt-0.5 shrink-0 text-danger" />
                        <span className="min-w-0 flex-1 break-words">{s}</span>
                      </li>
                    ))}
                  </ul>
                </div>
              </div>
            </div>
            <Link to="/verification" className="mt-3 inline-block text-sm font-semibold text-[#B85D19] hover:underline">
              {t('detail.howLevelsWork')}
            </Link>
          </Section>

          <div className="w-full max-w-full break-words rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-4 text-xs leading-relaxed text-[#57534E] sm:p-5">
            <strong className="text-[#1C1917]">{t('detail.disclaimerTitle')}</strong> {t('detail.disclaimerBody')}
          </div>
        </div>

        {/* Sidebar */}
        <aside className="w-full max-w-full min-w-0 lg:sticky lg:top-24 lg:self-start">
          <div className="w-full max-w-full min-w-0 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 shadow-[0_24px_60px_-40px_rgba(21,18,15,0.35)] sm:p-6">
            <div className="label !mb-1">{t('detail.investmentSought')}</div>
            <div className="font-display text-5xl font-light">{formatUsd(p.investmentUsd)}</div>
            <div className="mt-1 font-mono text-xs text-stone">US${p.investmentUsd.toLocaleString()}</div>
            {p.askingPriceUsd && (
              <div className="mt-1 text-sm text-stone">
                {t('detail.askingPrice', { price: formatUsd(p.askingPriceUsd) })}
              </div>
            )}
            <div className="mt-5">
              <div className="label">{t('detail.preferredDealTypes')}</div>
              <div className="flex flex-wrap gap-1.5">
                {p.dealTypes.map((d) => (
                  <span key={d} className="rounded-full border border-sand px-2.5 py-1 text-xs">
                    {tv(d)}
                  </span>
                ))}
              </div>
            </div>
            <div className="mt-6 space-y-2.5">
              <button onClick={handleRequestInformationClick} className="btn-primary w-full">
                {canRequestInfoOrQuote ? (
                  <MessageSquareText size={16} />
                ) : (
                  <Lock size={15} />
                )}
                {t('detail.requestInfo')}
              </button>
              <button onClick={handleRequestDiligenceClick} className="btn-ghost w-full">
                {canAccessDataRoom ? (
                  <Microscope size={16} />
                ) : (
                  <Lock size={15} className="text-ochre" />
                )}
                {t('detail.requestDiligence')}
              </button>
              <button onClick={() => toggle(p.id)} className="btn-ghost w-full" aria-pressed={saved}>
                {saved ? <BookmarkCheck size={16} className="text-ochre" /> : <Bookmark size={16} />}
                {saved ? t('detail.savedToShortlist') : t('detail.saveProject')}
              </button>
            </div>
            <dl className="mt-6 grid grid-cols-2 gap-4 border-t border-ink/10 pt-5 text-sm">
              <div>
                <dt className="label !mb-0.5">{t('detail.enquiries')}</dt>
                <dd className="font-semibold">{p.enquiries}</dd>
              </div>
              <div>
                <dt className="label !mb-0.5">{t('detail.listed')}</dt>
                <dd className="font-semibold">{formatDate(p.listedOn)}</dd>
              </div>
            </dl>
          </div>

          <div className="mt-4 rounded-2xl border border-ink/10 bg-white/50 p-5">
            <div className="flex items-center justify-between gap-2">
              <div className="label !mb-0">{t('detail.listedBy')}</div>
              <span
                className={`rounded-full px-2 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
                  hasDossierUnlocked
                    ? 'bg-moss-light text-moss'
                    : 'bg-ink text-gold'
                }`}
              >
                {hasDossierUnlocked ? 'Direct Unlocked' : 'Paid Unlock'}
              </span>
            </div>
            <div className="mt-3 flex items-center gap-3">
              <span className="grid h-11 w-11 shrink-0 place-items-center rounded-full bg-ink font-display text-paper">
                {p.owner.name
                  .split(' ')
                  .slice(0, 2)
                  .map((w) => w[0])
                  .join('')}
              </span>
              <div className="min-w-0">
                <div className="truncate font-medium">{p.owner.name}</div>
                <div className="text-xs text-stone">
                  {t('detail.memberSince', { kind: p.owner.kind, year: p.owner.memberSince })}
                </div>
              </div>
            </div>
            {hasDossierUnlocked ? (
              <div className="mt-3.5 space-y-1.5 rounded-xl border border-moss/25 bg-moss-light/45 p-3 font-mono text-[11px]">
                <a
                  href={`tel:${projectDossier.directPhone.replace(/\s+/g, '')}`}
                  className="block font-semibold text-ink hover:text-ochre hover:underline tabular-nums"
                >
                  {projectDossier.directPhone}
                </a>
                <a
                  href={`mailto:${projectDossier.directEmail}`}
                  className="block truncate text-ochre hover:underline"
                >
                  {projectDossier.directEmail}
                </a>
                <div className="text-[10px] text-stone">
                  {projectDossier.companyRegistration}
                </div>
              </div>
            ) : (
              <div className="mt-3.5">
                <p className="text-xs leading-relaxed text-stone">{t('detail.contactReleaseNote')}</p>
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  className="mt-2.5 inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-ochre hover:underline"
                >
                  <Lock size={11} /> Unlock Direct Phone and Email →
                </Link>
              </div>
            )}
          </div>

          <button
            onClick={() => setModal('report')}
            className="mt-4 flex w-full items-center justify-center gap-2 py-2 text-xs font-semibold text-stone hover:text-danger"
          >
            <Flag size={13} /> {t('detail.reportListing')}
          </button>
        </aside>
      </div>

      {related.length > 0 && (
        <section className="w-full max-w-full border-t border-[#DDD4C4] bg-[#EFEAE0] px-4 py-16 sm:px-6 lg:px-10 lg:py-20">
          <div className="mx-auto w-full max-w-[1920px] min-w-0">
            <h2 className="font-display mb-8 break-words text-2xl font-light text-[#1C1917] sm:text-3xl md:text-4xl">{t('detail.similarOpportunities')}</h2>
            <div className="grid grid-cols-1 gap-6 sm:grid-cols-2 lg:grid-cols-3">
              {related.map((r) => (
                <ProjectCard key={r.id} project={r} saved={isSaved(r.id)} onToggleSave={toggle} />
              ))}
            </div>
          </div>
        </section>
      )}

      {modal && <ActionModal kind={modal} project={p} onClose={() => setModal(null)} />}
      {upgradePrompt && (
        <UpgradeRequiredGate
          variant="modal"
          requiredPlan={upgradePrompt.requiredPlan}
          currentPlanLabel={plan.name}
          accountStateOverride={accountState}
          quotaSummary={upgradePrompt.quotaSummary}
          featureTitle={upgradePrompt.title}
          reason={upgradePrompt.reason}
          onClose={() => setUpgradePrompt(null)}
        />
      )}
    </div>
  )
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="w-full max-w-full min-w-0">
      <h2 className="font-display mb-5 break-words border-b border-[#DDD4C4] pb-3 text-2xl font-medium text-[#1C1917] sm:text-3xl">{title}</h2>
      {children}
    </section>
  )
}

function ActionModal({ kind, project, onClose }: { kind: Exclude<Modal, null>; project: Project; onClose: () => void }) {
  const { t } = useI18n()
  const [done, setDone] = useState<string | null>(null)
  const [errors, setErrors] = useState<Record<string, string>>({})
  const [acceptedTerms, setAcceptedTerms] = useState(false)
  const [acceptedPrivacy, setAcceptedPrivacy] = useState(false)

  const copy = {
    enquiry: {
      title: t('modal.enquiry.title'),
      intro: t('modal.enquiry.intro'),
      cta: t('modal.enquiry.cta'),
    },
    diligence: {
      title: t('modal.diligence.title'),
      intro: t('modal.diligence.intro'),
      cta: t('modal.diligence.cta'),
    },
    report: {
      title: t('modal.report.title'),
      intro: t('modal.report.intro'),
      cta: t('modal.report.cta'),
    },
  }[kind]

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose()
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const submit = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    const errs: Record<string, string> = {}
    if (kind !== 'report') {
      if (!String(data.get('name') ?? '').trim()) errs.name = t('modal.err.name')
      if (!/^\S+@\S+\.\S+$/.test(String(data.get('email') ?? ''))) errs.email = t('modal.err.email')
      if (!data.get('terms')) errs.terms = t('modal.err.terms')
    }
    if (!String(data.get('message') ?? '').trim()) {
      errs.message = kind === 'report' ? t('modal.err.reportMsg') : t('modal.err.shortMsg')
    }
    if (!data.get('privacy')) errs.privacy = t('modal.err.privacy')
    setErrors(errs)
    if (Object.keys(errs).length) return
    const prefix = kind === 'enquiry' ? 'ENQ' : kind === 'diligence' ? 'DDQ' : 'RPT'
    setDone(`${prefix}-${project.id.slice(3)}-${Math.floor(1000 + Math.random() * 9000)}`)
  }

  return (
    <div className="fixed inset-0 z-[70] grid place-items-end sm:place-items-center" role="dialog" aria-modal aria-labelledby="modal-title">
      <div className="absolute inset-0 bg-ink/60 backdrop-blur-sm animate-fade" onClick={onClose} />
      <div className="relative max-h-[92vh] w-full overflow-y-auto rounded-t-2xl bg-paper p-6 shadow-2xl animate-rise sm:max-w-lg sm:rounded-2xl sm:p-8">
        <button onClick={onClose} className="absolute right-4 top-4 rounded-full p-1.5 text-stone hover:bg-ink/5" aria-label={t('modal.close')}>
          <X size={18} />
        </button>

        {done ? (
          <div className="py-6 text-center">
            <CheckCircle2 size={44} className="mx-auto text-moss" />
            <h2 id="modal-title" className="font-display mt-5 text-3xl">
              {kind === 'report' ? t('modal.reportReceived') : t('modal.requestRecorded')}
            </h2>
            <p className="mt-3 text-stone">
              {kind === 'report' ? t('modal.reportThanks') : t('modal.requestThanks')}
            </p>
            <div className="mx-auto mt-6 inline-block rounded-lg border border-ink/10 bg-white px-4 py-2 font-mono text-sm">{done}</div>
            <button onClick={onClose} className="btn-primary mt-8 w-full">
              {t('modal.done')}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} noValidate>
            <p className="eyebrow text-ochre">{project.id}</p>
            <h2 id="modal-title" className="font-display mt-2 text-3xl">
              {copy.title}
            </h2>
            <p className="mt-2 text-sm leading-relaxed text-stone">{copy.intro}</p>

            <div className="mt-6 space-y-4">
              {kind !== 'report' && (
                <>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t('modal.fullName')} name="name" error={errors.name} />
                    <Field label={t('modal.email')} name="email" type="email" error={errors.email} />
                  </div>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <Field label={t('modal.organisation')} name="org" />
                    <label className="block">
                      <span className="label">{t('modal.youAre')}</span>
                      <select name="role" className="field">
                        <option>{t('modal.role.individual')}</option>
                        <option>{t('modal.role.investmentCo')}</option>
                        <option>{t('modal.role.miningCo')}</option>
                        <option>{t('modal.role.serviceProvider')}</option>
                      </select>
                    </label>
                  </div>
                </>
              )}
              {kind === 'report' && (
                <label className="block">
                  <span className="label">{t('modal.reason')}</span>
                  <select name="reason" className="field">
                    <option>{t('modal.reason.misleading')}</option>
                    <option>{t('modal.reason.expired')}</option>
                    <option>{t('modal.reason.duplicate')}</option>
                    <option>{t('modal.reason.fraud')}</option>
                    <option>{t('modal.reason.other')}</option>
                  </select>
                </label>
              )}
              <label className="block">
                <span className="label">{kind === 'report' ? t('modal.details') : t('modal.message')}</span>
                <textarea
                  name="message"
                  rows={4}
                  className="field resize-none"
                  placeholder={
                    kind === 'enquiry'
                      ? t('modal.placeholder.enquiry')
                      : kind === 'diligence'
                        ? t('modal.placeholder.diligence')
                        : t('modal.placeholder.report')
                  }
                />
                {errors.message && <span className="mt-1 block text-xs text-danger">{errors.message}</span>}
              </label>

              {kind !== 'report' && (
                <Check2
                  name="terms"
                  checked={acceptedTerms}
                  onChange={setAcceptedTerms}
                  error={errors.terms}
                >
                  I acknowledge the{' '}
                  <a
                    href="/legal/investor-terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-ochre underline hover:text-ochre-dark"
                  >
                    Investor Terms
                  </a>{' '}
                  and agree to the{' '}
                  <a
                    href="/legal/facilitation-success-fee-terms"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="font-semibold text-ochre underline hover:text-ochre-dark"
                  >
                    Facilitation and Success-Fee Terms
                  </a>{' '}
                  (including non-circumvention).
                </Check2>
              )}
              <Check2
                name="privacy"
                checked={acceptedPrivacy}
                onChange={setAcceptedPrivacy}
                error={errors.privacy}
              >
                I agree to the processing of my enquiry under the{' '}
                <a
                  href="/legal/privacy-policy"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-semibold text-ochre underline hover:text-ochre-dark"
                >
                  Privacy Policy
                </a>
                .
              </Check2>
            </div>

            <button
              type="submit"
              disabled={(kind !== 'report' && !acceptedTerms) || !acceptedPrivacy}
              className="btn-primary mt-6 w-full disabled:cursor-not-allowed disabled:opacity-50"
            >
              {copy.cta}
            </button>
          </form>
        )}
      </div>
    </div>
  )
}

function Field({ label, name, type = 'text', error }: { label: string; name: string; type?: string; error?: string }) {
  return (
    <label className="block">
      <span className="label">{label}</span>
      <input name={name} type={type} className={`field ${error ? '!border-danger' : ''}`} aria-invalid={!!error} />
      {error && <span className="mt-1 block text-xs text-danger">{error}</span>}
    </label>
  )
}

function Check2({
  name,
  checked,
  onChange,
  error,
  children,
}: {
  name: string
  checked: boolean
  onChange: (checked: boolean) => void
  error?: string
  children: React.ReactNode
}) {
  return (
    <label className="flex cursor-pointer gap-3 text-xs leading-relaxed text-ink/80">
      <input
        type="checkbox"
        name={name}
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
        className="mt-0.5 h-4 w-4 shrink-0 accent-ochre"
      />
      <span>
        {children}
        {error && <span className="mt-1 block text-danger">{error}</span>}
      </span>
    </label>
  )
}
