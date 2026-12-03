import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import {
  ArrowRight,
  Search,
  FileCheck2,
  Landmark,
  Lock,
  Flag,
  ScrollText,
  Users,
  Pickaxe,
  BadgeCheck,
  Briefcase,
  Compass,
} from 'lucide-react'
import {
  MINERALS,
  OPPORTUNITY_TYPES,
  PROJECTS,
  REGIONS,
} from '../data/fixtures'
import { img, imgSrcSet } from '../lib/img'
import { useSavedProjects } from '../lib/saved'
import BriefingReaderDrawer from '../components/BriefingReaderDrawer'
import { useAuthState } from '../lib/supabaseAuth'
import { useI18n } from '../i18n'
import ProjectCard from '../components/ProjectCard'
import TanzaniaMap, { MapLegend } from '../components/TanzaniaMap'

export const Route = createFileRoute('/')({
  component: Home,
})

function Home() {
  return (
    <>
      <Hero />
      <Stats />
      <OpportunityStreamsShowcase />
      <Featured />
      <HowItWorks />
      <VerificationLadder />
      <MapTeaser />
      <Audiences />
      <Services />
      <Trust />
      <Insights />
      <FinalCta />
    </>
  )
}

function Hero() {
  const { t, tv } = useI18n()
  const navigate = useNavigate()
  const [mineral, setMineral] = useState('')
  const [region, setRegion] = useState('')
  const [type, setType] = useState('')
  const [q, setQ] = useState('')

  const submit = (e: React.FormEvent) => {
    e.preventDefault()
    navigate({
      to: '/opportunities',
      search: {
        q: q || undefined,
        mineral: mineral || undefined,
        region: region || undefined,
        type: type || undefined,
      },
    })
  }

  return (
    <section className="grain relative isolate min-h-[100svh] overflow-hidden bg-ink text-paper">
      <img
        src={img('hero', 1920, 80)}
        srcSet={imgSrcSet('hero', [768, 1280, 1920, 2560])}
        sizes="100vw"
        alt={t('home.hero.imageAlt')}
        className="absolute inset-0 -z-10 h-full w-full object-cover animate-fade"
        fetchPriority="high"
      />
      <div className="absolute inset-0 -z-10 bg-[linear-gradient(180deg,rgba(21,18,15,0.7)_0%,rgba(21,18,15,0.25)_35%,rgba(21,18,15,0.55)_65%,rgba(21,18,15,0.97)_100%)]" />

      <div className="mx-auto flex min-h-[100svh] w-full max-w-[1920px] flex-col justify-end px-4 pb-14 pt-32 sm:px-6 lg:px-8 lg:pb-20 xl:px-10">
        <p className="eyebrow mb-6 text-gold animate-rise">{t('home.hero.eyebrow')}</p>
        <h1 className="font-display max-w-6xl break-words text-[clamp(2.6rem,7.8vw,7rem)] font-light leading-[0.95] animate-rise [animation-delay:120ms]">
          {t('home.hero.titleDiscover')} <em className="font-normal italic text-gold">{t('home.hero.titleVerify')}</em>{' '}
          {t('home.hero.titleConnect')}
        </h1>
        <p className="mt-7 max-w-2xl text-lg leading-relaxed text-paper/80 animate-rise [animation-delay:240ms]">
          {t('home.hero.subtitle')}
        </p>

        <form
          onSubmit={submit}
          className="mt-10 grid gap-2 rounded-xl border border-paper/15 bg-ink/60 p-2 shadow-2xl backdrop-blur-xl animate-rise [animation-delay:360ms] md:grid-cols-[1.4fr_1fr_1fr_1.2fr_auto]"
          role="search"
        >
          <label className="relative">
            <span className="sr-only">{t('home.hero.keywordLabel')}</span>
            <Search size={16} className="pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2 text-paper/50" />
            <input
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder={t('home.hero.searchPlaceholder')}
              className="h-12 w-full rounded-lg bg-paper/[0.06] pl-10 pr-3 text-sm text-paper outline-none placeholder:text-paper/45 focus:bg-paper/10"
            />
          </label>
          <HeroSelect
            label={t('home.hero.mineral')}
            allLabel={t('home.hero.allMinerals')}
            value={mineral}
            onChange={setMineral}
            options={MINERALS}
            renderOption={tv}
          />
          <HeroSelect
            label={t('home.hero.region')}
            allLabel={t('home.hero.allRegions')}
            value={region}
            onChange={setRegion}
            options={[...REGIONS]}
          />
          <HeroSelect
            label={t('home.hero.opportunityType')}
            allLabel={t('home.hero.allOpportunityTypes')}
            value={type}
            onChange={setType}
            options={OPPORTUNITY_TYPES}
            renderOption={tv}
          />
          <button type="submit" className="btn-primary h-12 whitespace-nowrap !px-6">
            {t('home.hero.searchBtn')} <ArrowRight size={16} />
          </button>
        </form>

        <div className="mt-6 flex flex-wrap items-center gap-x-6 gap-y-3 text-sm text-paper/60 animate-rise [animation-delay:480ms]">
          <span className="eyebrow text-paper/40">{t('home.hero.popular')}</span>
          {(['Gold', 'Tanzanite', 'Graphite', 'Rare Earths'] as const).map((m) => (
            <Link key={m} to="/opportunities" search={{ mineral: m }} className="link-underline hover:text-paper">
              {tv(m)}
            </Link>
          ))}
          <span className="hidden h-4 w-px bg-paper/20 sm:block" />
          <Link to="/list-a-project" className="font-medium text-gold hover:text-paper">
            {t('home.hero.haveProject')}
          </Link>
        </div>

        {/* Grounded Auth & Due-Diligence Vault Banner */}
        <GroundedAuthHeroBanner />
      </div>
    </section>
  )
}

function GroundedAuthHeroBanner() {
  const { session, isAdmin } = useAuthState()

  return (
    <div className="mt-8 flex flex-col items-start justify-between gap-4 rounded-xl border border-paper/15 bg-ink/60 p-5 shadow-2xl backdrop-blur-xl sm:flex-row sm:items-center">
      <div className="flex items-start gap-3.5">
        <div className="mt-0.5 flex h-10 w-10 shrink-0 items-center justify-center rounded-lg border border-paper/15 bg-paper/[0.06] text-paper/80">
          <Lock size={18} />
        </div>
        <div>
          <div className="flex flex-col gap-0.5">
            <span className="font-mono text-xs font-semibold uppercase tracking-wider text-[#E6DFD3] sm:text-[13px]">
              Verified Member Workspace
            </span>
            <h2 className="font-display text-base font-semibold text-paper">
              {session
                ? `Welcome, ${session.user.fullName}`
                : 'Enterprise Due-Diligence Vault and Marketplace Portal'}
            </h2>
          </div>
          <p className="mt-1.5 text-sm font-normal leading-relaxed text-[#D6D2C9]">
            {session
              ? `Access your private due-diligence dossiers, membership plan, and listings${isAdmin ? ' or open the Admin Dashboard' : ''}.`
              : 'Sign in or create an account to access private geological dossiers, real-time multi-currency conversion, and verified marketplace listings.'}
          </p>
        </div>
      </div>

      <div className="flex shrink-0 flex-wrap items-center gap-2.5">
        {session ? (
          <>
            <Link to="/dashboard" className="btn-primary !py-2.5 !px-4 text-xs">
              Open Grounded Dashboard <ArrowRight size={14} />
            </Link>
            {isAdmin && (
              <Link
                to="/admin"
                className="rounded-md border border-paper/20 bg-paper/[0.06] px-4 py-2.5 text-xs font-semibold text-paper transition hover:bg-paper/15"
              >
                Admin Dashboard
              </Link>
            )}
          </>
        ) : (
          <>
            <Link
              to="/login"
              className="rounded-md border border-paper/25 bg-paper/10 px-4 py-2.5 text-xs font-semibold text-paper transition hover:bg-paper/20"
            >
              Sign In
            </Link>
            <Link to="/signup" className="btn-primary !py-2.5 !px-4 text-xs">
              Create Vault Account <ArrowRight size={14} />
            </Link>
          </>
        )}
      </div>
    </div>
  )
}

function HeroSelect({
  label,
  allLabel,
  value,
  onChange,
  options,
  renderOption,
}: {
  label: string
  allLabel: string
  value: string
  onChange: (v: string) => void
  options: readonly string[]
  renderOption?: (o: string) => string
}) {
  return (
    <label>
      <span className="sr-only">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-12 w-full cursor-pointer appearance-none rounded-lg bg-paper/[0.06] bg-[url('data:image/svg+xml,%3Csvg%20xmlns=%22http://www.w3.org/2000/svg%22%20width=%2212%22%20height=%2212%22%20fill=%22none%22%20stroke=%22%23f6f1e7%22%20stroke-opacity=%22.5%22%20stroke-width=%221.5%22%3E%3Cpath%20d=%22M2%204l4%204%204-4%22/%3E%3C/svg%3E')] bg-[length:12px] bg-[right_14px_center] bg-no-repeat px-3.5 pr-9 text-sm text-paper outline-none focus:bg-paper/10 [&>option]:text-ink"
      >
        <option value="">{allLabel}</option>
        {options.map((o) => (
          <option key={o} value={o}>
            {renderOption ? renderOption(o) : o}
          </option>
        ))}
      </select>
    </label>
  )
}

function Stats() {
  const { fixtures } = useI18n()
  return (
    <section className="border-b border-ink/10 bg-ink text-paper">
      <div className="mx-auto grid w-full max-w-[1920px] grid-cols-2 divide-paper/10 px-4 sm:px-6 lg:grid-cols-4 lg:divide-x lg:px-8 xl:px-10">
        {fixtures.platformStats.map((s) => (
          <div key={s.label} className="py-10 lg:px-8 first:lg:pl-0">
            <div className="font-display text-4xl font-light text-gold md:text-5xl">{s.value}</div>
            <div className="mt-2 text-sm text-paper/60">{s.label}</div>
          </div>
        ))}
      </div>
    </section>
  )
}

function SectionHead({
  eyebrow,
  title,
  body,
  action,
  dark,
}: {
  eyebrow: string
  title: React.ReactNode
  body?: string
  action?: React.ReactNode
  dark?: boolean
}) {
  return (
    <div className="mb-10 flex w-full min-w-0 flex-col justify-between gap-6 lg:mb-12 lg:flex-row lg:items-end">
      <div className="min-w-0 flex-1">
        <p className={`eyebrow mb-3 ${dark ? 'text-gold' : 'text-[#B85D19]'}`}>{eyebrow}</p>
        <h2
          className={`w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-balance sm:text-4xl lg:text-5xl ${
            dark ? 'text-white' : 'text-[#1C1917]'
          }`}
        >
          {title}
        </h2>
        {body && (
          <p
            className={`mt-4 max-w-4xl break-words text-base leading-relaxed sm:text-lg ${
              dark ? 'text-paper/75' : 'text-[#44403C]'
            }`}
          >
            {body}
          </p>
        )}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  )
}

function OpportunityStreamsShowcase() {
  const { t } = useI18n()

  return (
    <section className="w-full max-w-full overflow-x-hidden border-b border-[#DDD4C4] bg-[#F3EFE6] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20 xl:px-10">
      <div className="mx-auto flex w-full max-w-[1920px] min-w-0 flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-3 text-[#B85D19]">{t('opp.streams.eyebrow')}</p>
          <h2 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
            {t('opp.streams.titlePre')}
            <em className="italic">{t('opp.streams.titleEm')}</em>
          </h2>
          <p className="mt-4 max-w-4xl break-words text-base leading-relaxed text-[#44403C] sm:text-lg">
            {t('opp.streams.subtitle')}
          </p>
        </div>
        <Link to="/opportunities" className="btn-ghost shrink-0">
          {t('home.featured.browseAll', { count: PROJECTS.length })}{' '}
          <ArrowRight size={16} />
        </Link>
      </div>
    </section>
  )
}

function Featured() {
  const { t } = useI18n()
  const { isSaved, toggle } = useSavedProjects()
  const featured = PROJECTS.filter((p) => p.featured)
  return (
    <section className="w-full max-w-full overflow-x-hidden bg-[#FAF8F5] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24 xl:px-10">
      <div className="mx-auto w-full max-w-[1920px] min-w-0">
        <SectionHead
          eyebrow={t('home.featured.eyebrow')}
          title={
            <>
              {t('home.featured.titlePre')}
              <em className="italic">{t('home.featured.titleEm')}</em>
              {t('home.featured.titlePost')}
            </>
          }
          body={t('home.featured.body')}
          action={
            <Link to="/opportunities" className="btn-ghost shrink-0">
              {t('home.featured.browseAll', { count: PROJECTS.length })} <ArrowRight size={16} />
            </Link>
          }
        />
        <div className="grid grid-cols-1 items-stretch gap-6 sm:grid-cols-2 xl:grid-cols-4">
          {featured.map((p) => (
            <ProjectCard key={p.id} project={p} saved={isSaved(p.id)} onToggleSave={toggle} />
          ))}
        </div>
      </div>
    </section>
  )
}

function HowItWorks() {
  const { t } = useI18n()
  const [tab, setTab] = useState<'investor' | 'owner'>('investor')

  const investorSteps = [
    { num: '01', t: t('home.how.inv1.t'), d: t('home.how.inv1.d') },
    { num: '02', t: t('home.how.inv2.t'), d: t('home.how.inv2.d') },
    { num: '03', t: t('home.how.inv3.t'), d: t('home.how.inv3.d') },
  ]
  const ownerSteps = [
    { num: '01', t: t('home.how.own1.t'), d: t('home.how.own1.d') },
    { num: '02', t: t('home.how.own2.t'), d: t('home.how.own2.d') },
    { num: '03', t: t('home.how.own3.t'), d: t('home.how.own3.d') },
  ]
  const steps = tab === 'investor' ? investorSteps : ownerSteps

  return (
    <section
      id="how-it-works"
      className="scroll-mt-20 w-full max-w-full overflow-x-hidden border-y border-[#DDD4C4] bg-[#F3EFE6] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20 xl:px-10"
    >
      <div className="mx-auto w-full max-w-[1920px] min-w-0">
        <div className="mb-8 flex w-full min-w-0 flex-col justify-between gap-6 lg:mb-10 lg:flex-row lg:items-end">
          <div className="min-w-0 flex-1">
            <p className="eyebrow mb-3 text-[#B85D19]">{t('home.how.eyebrow')}</p>
            <h2 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
              {t('home.how.title')}
            </h2>
            <p className="mt-3.5 max-w-4xl break-words text-base leading-relaxed text-[#44403C] sm:text-lg">
              {t('home.how.subtitle')}
            </p>
          </div>

          <div
            className="inline-flex w-fit shrink-0 flex-wrap rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-1"
            role="tablist"
            aria-label={t('home.how.eyebrow')}
          >
            {(
              [
                ['investor', t('home.how.forInvestors')],
                ['owner', t('home.how.forOwners')],
              ] as const
            ).map(([id, label]) => {
              const active = tab === id
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setTab(id)}
                  className={`min-h-[40px] rounded-lg px-4 py-2 text-sm font-semibold transition-colors ${
                    active
                      ? 'bg-[#B85D19] text-[#FAF8F5] shadow-2xs'
                      : 'text-[#57534E] hover:text-[#1C1917]'
                  }`}
                >
                  {label}
                </button>
              )
            })}
          </div>
        </div>

        <ol
          role="tabpanel"
          className="grid grid-cols-1 items-stretch gap-5 lg:grid-cols-3 lg:gap-6"
        >
          {steps.map((s) => (
            <li
              key={`${tab}-${s.num}`}
              className="flex h-full min-w-0 flex-col rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 lg:p-7"
            >
              <span className="font-mono text-xs font-bold tracking-[0.14em] text-[#B85D19] tabular-nums">
                {s.num}
              </span>
              <h3 className="mt-3 font-display break-words text-xl font-medium leading-snug text-[#1C1917] lg:text-2xl">
                {s.t}
              </h3>
              <p className="mt-2.5 break-words text-sm leading-relaxed text-[#44403C] lg:text-[15px]">
                {s.d}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  )
}

function VerificationLadder() {
  const { t } = useI18n()
  return (
    <section className="w-full max-w-full overflow-x-hidden bg-[#FAF8F5] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24 xl:px-10">
      <div className="mx-auto flex w-full max-w-[1920px] min-w-0 flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-3 text-[#B85D19]">{t('home.ladder.eyebrow')}</p>
          <h2 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
            {t('home.ladder.title1')}{' '}
            <em className="italic">{t('home.ladder.title2')}</em>
          </h2>
          <p className="mt-4 max-w-4xl break-words text-base leading-relaxed text-[#44403C] sm:text-lg">
            {t('home.ladder.body')}
          </p>
        </div>
        <Link to="/verification" className="btn-ghost shrink-0">
          {t('home.ladder.cta')} <ArrowRight size={16} />
        </Link>
      </div>
    </section>
  )
}

function MapTeaser() {
  const { t } = useI18n()
  const zones = [
    t('home.mapTeaser.zone1'),
    t('home.mapTeaser.zone2'),
    t('home.mapTeaser.zone3'),
    t('home.mapTeaser.zone4'),
  ]
  return (
    <section className="relative w-full max-w-full overflow-hidden bg-ink px-4 py-16 text-paper sm:px-6 sm:py-20 lg:px-8 lg:py-28 xl:px-10">
      <div className="contours absolute inset-0" aria-hidden />
      <div className="relative mx-auto grid w-full max-w-[1920px] min-w-0 grid-cols-1 items-center gap-10 lg:grid-cols-2 lg:gap-14">
        <div className="min-w-0">
          <p className="eyebrow mb-3 text-gold">{t('home.mapTeaser.eyebrow')}</p>
          <h2 className="w-full max-w-3xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-white text-balance sm:text-4xl lg:text-5xl">
            {t('home.mapTeaser.titlePre')}
            <em className="italic">{t('home.mapTeaser.titleEm')}</em>
          </h2>
          <p className="mt-4 max-w-2xl break-words text-base leading-relaxed text-paper/75 sm:text-lg">
            {t('home.mapTeaser.body')}
          </p>
          <ul className="mt-7 grid w-full max-w-2xl grid-cols-1 gap-3 text-sm text-paper/85 sm:grid-cols-2">
            {zones.map((x) => (
              <li
                key={x}
                className="flex min-w-0 items-center gap-2.5 rounded-xl border border-paper/12 bg-paper/[0.04] px-3.5 py-2.5"
              >
                <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-gold" />
                <span className="min-w-0 break-words">{x}</span>
              </li>
            ))}
          </ul>
          <Link to="/map" className="btn-primary mt-8 inline-flex">
            {t('home.mapTeaser.cta')} <Compass size={16} />
          </Link>
        </div>
        <div className="relative min-w-0 max-w-full overflow-hidden">
          <TanzaniaMap projects={PROJECTS} variant="dark" className="w-full" />
          <div className="mt-4">
            <MapLegend dark />
          </div>
        </div>
      </div>
    </section>
  )
}

function Audiences() {
  const { t } = useI18n()
  return (
    <section className="w-full max-w-full overflow-x-hidden bg-[#FAF8F5] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24 xl:px-10">
      <div className="mx-auto grid w-full max-w-[1920px] min-w-0 grid-cols-1 items-stretch gap-6 lg:grid-cols-2">
        <article className="relative isolate flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl bg-ink p-8 text-paper sm:p-10 md:p-14">
          <img
            src={img('field', 1200)}
            alt={t('home.audiences.fieldAlt')}
            loading="lazy"
            className="absolute inset-0 -z-10 h-full w-full object-cover opacity-55"
          />
          <div className="absolute inset-0 -z-10 bg-gradient-to-t from-ink via-ink/70 to-ink/20" />
          <Briefcase className="text-gold" />
          <div className="mt-20 md:mt-32">
            <h3 className="font-display break-words text-3xl font-light leading-tight text-white sm:text-4xl">
              {t('home.audiences.investorsTitle')}
            </h3>
            <p className="mt-4 max-w-xl break-words leading-relaxed text-paper/80">
              {t('home.audiences.investorsBody')}
            </p>
            <Link to="/pricing" className="btn-primary mt-8 inline-flex">
              {t('home.audiences.investorsCta')} <ArrowRight size={16} />
            </Link>
          </div>
        </article>
        <article className="relative flex h-full min-w-0 flex-col justify-between overflow-hidden rounded-2xl border border-[#DDD4C4] bg-[#B85D19] p-8 text-[#FAF8F5] sm:p-10 md:p-14">
          <div className="contours absolute inset-0 opacity-80 mix-blend-overlay" aria-hidden />
          <Pickaxe className="relative text-[#FAF8F5]" />
          <div className="relative mt-20 md:mt-32">
            <h3 className="font-display break-words text-3xl font-light leading-tight text-white sm:text-4xl">
              {t('home.audiences.ownersTitle')}
            </h3>
            <p className="mt-4 max-w-xl break-words leading-relaxed text-white/90">
              {t('home.audiences.ownersBody')}
            </p>
            <Link
              to="/list-a-project"
              className="mt-8 inline-flex items-center gap-2 rounded-md bg-ink px-5 py-3 text-sm font-semibold text-paper transition hover:bg-ink-2"
            >
              {t('home.audiences.ownersCta')} <ArrowRight size={16} />
            </Link>
          </div>
        </article>
      </div>
    </section>
  )
}

function Services() {
  const { t } = useI18n()
  return (
    <section className="w-full max-w-full overflow-x-hidden border-t border-[#DDD4C4] bg-[#FAF8F5] px-4 py-14 sm:px-6 sm:py-16 lg:px-8 lg:py-20 xl:px-10">
      <div className="mx-auto flex w-full max-w-[1920px] min-w-0 flex-col items-start justify-between gap-6 lg:flex-row lg:items-end">
        <div className="min-w-0 flex-1">
          <p className="eyebrow mb-3 text-[#B85D19]">{t('home.services.eyebrow')}</p>
          <h2 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
            {t('home.services.title')}
          </h2>
          <p className="mt-4 max-w-4xl break-words text-base leading-relaxed text-[#44403C] sm:text-lg">
            {t('home.services.body')}
          </p>
        </div>
        <Link to="/services" className="btn-ghost shrink-0">
          {t('home.services.cta')} <ArrowRight size={16} />
        </Link>
      </div>
    </section>
  )
}

function Trust() {
  const { t } = useI18n()
  const trustItems = [
    { icon: FileCheck2, t: t('home.trust.t1'), d: t('home.trust.d1') },
    { icon: BadgeCheck, t: t('home.trust.t2'), d: t('home.trust.d2') },
    { icon: Lock, t: t('home.trust.t3'), d: t('home.trust.d3') },
    { icon: ScrollText, t: t('home.trust.t4'), d: t('home.trust.d4') },
    { icon: Landmark, t: t('home.trust.t5'), d: t('home.trust.d5') },
    { icon: Flag, t: t('home.trust.t6'), d: t('home.trust.d6') },
  ]
  return (
    <section className="w-full max-w-full overflow-x-hidden border-y border-[#DDD4C4] bg-[#F3EFE6] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24 xl:px-10">
      <div className="mx-auto w-full max-w-[1920px] min-w-0">
        <div className="mb-10 w-full min-w-0 lg:mb-12">
          <p className="eyebrow mb-3 text-[#B85D19]">{t('home.trust.eyebrow')}</p>
          <h2 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
            {t('home.trust.titlePre')}
            <em className="italic">{t('home.trust.titleEm')}</em>
          </h2>
          <p className="mt-4 max-w-4xl break-words text-base leading-relaxed text-[#44403C] sm:text-lg">
            {t('home.trust.body')}
          </p>
        </div>

        <div className="grid grid-cols-1 items-stretch gap-5 sm:grid-cols-2 lg:grid-cols-3 lg:gap-6">
          {trustItems.map(({ icon: Icon, t: title, d }) => (
            <div
              key={title}
              className="flex h-full min-w-0 flex-col rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6"
            >
              <Icon className="shrink-0 text-[#B85D19]" size={22} strokeWidth={1.75} />
              <h3 className="mt-4 font-display break-words text-xl font-medium leading-snug text-[#1C1917] lg:text-2xl">
                {title}
              </h3>
              <p className="mt-2.5 break-words text-sm leading-relaxed text-[#44403C] lg:text-[15px]">
                {d}
              </p>
            </div>
          ))}
        </div>

        <div className="mt-10 flex w-full min-w-0 flex-col gap-3.5 rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-5 sm:flex-row sm:items-center sm:p-6">
          <Users className="shrink-0 text-[#B85D19]" size={20} />
          <p className="min-w-0 flex-1 break-words text-sm leading-relaxed text-[#44403C]">
            <strong className="font-semibold text-[#1C1917]">
              {t('home.trust.scamTitle')}
            </strong>{' '}
            {t('home.trust.scamBody')}
          </p>
        </div>
      </div>
    </section>
  )
}

function Insights() {
  const { t, fixtures } = useI18n()
  const [activeBriefing, setActiveBriefing] = useState<number | null>(null)

  return (
    <section className="w-full max-w-full overflow-x-hidden bg-[#FAF8F5] px-4 py-16 sm:px-6 sm:py-20 lg:px-8 lg:py-24 xl:px-10">
      <div className="mx-auto w-full max-w-[1920px] min-w-0">
        <SectionHead eyebrow={t('home.insights.eyebrow')} title={t('home.insights.title')} />
        <div className="grid grid-cols-1 items-stretch gap-6 md:grid-cols-3">
          {fixtures.insights.map((a, i) => (
            <button
              key={a.title}
              type="button"
              onClick={() => setActiveBriefing(i)}
              className="group flex h-full min-w-0 flex-col rounded-2xl border border-[#DDD4C4] bg-[#F3EFE6]/55 p-7 text-left transition duration-200 hover:border-[#B85D19]/60 hover:bg-[#FAF8F5] hover:shadow-sm focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#B85D19]"
            >
              <div className="flex w-full items-center justify-between gap-2 font-mono text-[11px] uppercase tracking-wider text-[#57534E]">
                <span className="truncate font-semibold text-[#B85D19]">{a.tag}</span>
                <span className="shrink-0">{t('home.insights.minRead', { minutes: a.minutes })}</span>
              </div>
              <span className="font-display mt-8 text-5xl font-light text-[#1C1917]/15">
                {String(i + 1).padStart(2, '0')}
              </span>
              <h3 className="font-display mt-4 break-words text-2xl leading-snug text-[#1C1917] transition group-hover:text-[#B85D19]">
                {a.title}
              </h3>
              <p className="mt-3 break-words text-sm leading-relaxed text-[#44403C]">{a.excerpt}</p>
              <span className="mt-auto inline-flex items-center gap-1.5 pt-8 text-sm font-semibold text-[#1C1917] transition group-hover:text-[#B85D19]">
                <span>{t('home.insights.comingSoon')}</span>
                <ArrowRight
                  size={15}
                  className="transition-transform duration-200 group-hover:translate-x-1"
                />
              </span>
            </button>
          ))}
        </div>
      </div>

      <BriefingReaderDrawer
        activeIndex={activeBriefing}
        onClose={() => setActiveBriefing(null)}
        onSelectIndex={(idx) => setActiveBriefing(idx)}
      />
    </section>
  )
}

function FinalCta() {
  const { t } = useI18n()
  return (
    <section className="relative w-full max-w-full overflow-hidden border-t border-[#DDD4C4] bg-[#F3EFE6] px-4 py-20 text-center sm:px-6 sm:py-24 lg:px-8 lg:py-28 xl:px-10">
      <div className="mx-auto flex w-full max-w-[1920px] min-w-0 flex-col items-center">
        <p className="eyebrow mb-4 text-[#B85D19]">{t('home.finalCta.eyebrow')}</p>
        <h2 className="w-full max-w-5xl font-display break-words text-4xl font-light leading-[1.06] tracking-tight text-[#1C1917] text-balance sm:text-5xl lg:text-6xl">
          {t('home.finalCta.titlePre')}
          <em className="italic">{t('home.finalCta.titleEm')}</em>
        </h2>
        <div className="mt-9 flex w-full flex-col items-center justify-center gap-3 sm:w-auto sm:flex-row">
          <Link to="/list-a-project" className="btn-primary min-h-[46px] w-full justify-center sm:w-auto">
            {t('home.finalCta.listBtn')} <ArrowRight size={16} />
          </Link>
          <Link to="/opportunities" className="btn-ghost min-h-[46px] w-full justify-center sm:w-auto">
            {t('home.finalCta.browseBtn')}
          </Link>
        </div>
      </div>
    </section>
  )
}
