import { useCallback, useEffect, useMemo, useState } from 'react'
import { createFileRoute, Link } from '@tanstack/react-router'
import {
  ArrowRight,
  BadgeCheck,
  Building2,
  Check,
  CircleSlash,
  Clock,
  Compass,
  Copy,
  ExternalLink,
  FileCheck2,
  Pickaxe,
  ShieldCheck,
  UserCheck,
  Wrench,
} from 'lucide-react'
import {
  AccountVerificationStatusPill,
  OneTimeAccountVerificationCard,
  PaidPublishingUpgradeCard,
} from '../components/OneTimeVerificationGate'
import {
  APPLICANT_CATEGORY_LIST,
  getSubscriptionTierLabel,
  resolveAccountPublishingGate,
  type ApplicantCategory,
} from '../lib/accountEntitlement'
import { useSubscription } from '../lib/subscriptions'
import {
  buildPublicCounterpartyUrl,
  copyTextToClipboard,
  fetchMyPublicProfileSlug,
} from '../lib/publicCounterparty'
import {
  fetchGroundedUserData,
  fetchMyLatestVerificationSubmission,
  useAuthState,
  type MyLatestVerificationSubmission,
} from '../lib/supabaseAuth'
import { useLanguageUi } from '../i18n'

export const Route = createFileRoute('/verification')({
  head: () => ({
    meta: [{ title: 'Account Verification — Verify Once, Publish Freely · MineConnect' }],
  }),
  component: VerificationPage,
})

const APPLICANT_ICONS: Record<ApplicantCategory, typeof Building2> = {
  individual: UserCheck,
  company: Building2,
  mine_operator: Pickaxe,
}

function VerificationPage() {
  const { lang, ui } = useLanguageUi()
  const { session, profile: authProfile, isAdmin, loading: authLoading } = useAuthState()
  const {
    planId,
    accountState,
    isPaidActive,
    entitlements,
    refreshSubscription,
  } = useSubscription()

  const [freshProfile, setFreshProfile] = useState(authProfile)
  const [latestSubmission, setLatestSubmission] =
    useState<MyLatestVerificationSubmission | null>(null)
  const [loadingSubmission, setLoadingSubmission] = useState(false)
  const [myPublicSlug, setMyPublicSlug] = useState<string | null>(null)
  const [copiedProfileLink, setCopiedProfileLink] = useState(false)

  const userId = session?.user.id ?? null

  useEffect(() => {
    setFreshProfile(authProfile)
  }, [authProfile])

  useEffect(() => {
    if (!copiedProfileLink) return
    const timer = window.setTimeout(() => setCopiedProfileLink(false), 2500)
    return () => window.clearTimeout(timer)
  }, [copiedProfileLink])

  const loadAccountVerificationContext = useCallback(async () => {
    if (!userId) {
      setLatestSubmission(null)
      setMyPublicSlug(null)
      return
    }
    setLoadingSubmission(true)
    try {
      const [grounded, latest, slugRes] = await Promise.all([
        fetchGroundedUserData(),
        fetchMyLatestVerificationSubmission(),
        fetchMyPublicProfileSlug(),
      ])
      if (grounded.profile) {
        setFreshProfile(grounded.profile)
      }
      setLatestSubmission(latest)
      setMyPublicSlug(slugRes.verified && slugRes.slug ? slugRes.slug : null)
    } finally {
      setLoadingSubmission(false)
    }
  }, [userId])

  useEffect(() => {
    void loadAccountVerificationContext()
  }, [loadAccountVerificationContext])

  const activeProfile = freshProfile ?? authProfile

  const gate = useMemo(
    () =>
      resolveAccountPublishingGate({
        planId,
        isPaidActive,
        isAdmin,
        profile: activeProfile,
        activeListingsCount: entitlements.active_listings_count,
        maxActiveListings: entitlements.max_active_listings,
      }),
    [
      planId,
      isPaidActive,
      isAdmin,
      activeProfile,
      entitlements.active_listings_count,
      entitlements.max_active_listings,
    ],
  )

  const tierLabel = getSubscriptionTierLabel(gate.subscription_tier)
  const isVerifiedUser = Boolean(session && gate.verification_status === 'verified')

  return (
    <div data-language={lang} className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pt-[72px] text-[#1C1917]">
      {/* Header */}
      <section className="border-b border-[#DDD4C4] bg-[#F3EFE6]">
        <div className="mx-auto w-full max-w-[1920px] min-w-0 px-4 py-9 sm:px-6 sm:py-11 lg:px-8 lg:py-12 xl:px-10">
          <div className="w-full min-w-0">
            <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.18em] text-[#B85D19]">
              {ui(
                'Account Credibility · Verify-Once, Publish-Freely',
                'Uaminifu wa Akaunti · Thibitisha Mara Moja, Chapisha kwa Uhuru',
                'Credibilidad de Cuenta · Verifique Una Vez, Publique Libremente',
              )}
            </p>
            <h1 className="mt-2.5 w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-[#1C1917] text-balance sm:text-4xl lg:text-5xl">
              {ui('Verify your account once,', 'Thibitisha akaunti yako mara moja,', 'Verifique su cuenta una vez,')}{' '}
              <em className="italic">
                {ui('publish freely', 'chapisha kwa uhuru', 'publique libremente')}
              </em>
            </h1>
            <p className="mt-3.5 max-w-4xl break-words text-sm leading-relaxed text-[#44403C] sm:text-base">
              {ui(
                'Every publisher on MineConnect completes a single credibility check matched to their role. Once approved alongside an active Operator Pro or Institutional / JV Desk subscription, your opportunities and services publish immediately within your plan quota—without repetitive per-listing queues.',
                'Kila mchapishaji kwenye MineConnect hukamilisha uhakiki mmoja wa uaminifu kulingana na nafasi yake. Ukishaidhinishwa ukiwa na mpango hai wa Operator Pro au Institutional / JV Desk, fursa na huduma zako huchapishwa papo hapo bila foleni za kurudia.',
                'Cada editor en MineConnect completa una única verificación según su perfil. Una vez aprobada con una suscripción activa Operator Pro o Institutional / JV Desk, sus anuncios se publican de inmediato.',
              )}
            </p>
          </div>
        </div>
      </section>

      {/* Active Account Verification Intake / Standing Panel */}
      <section
        id="account-verification-panel"
        className="mx-auto w-full max-w-[1920px] px-4 py-10 sm:px-6 lg:px-8 xl:px-10"
      >
        {authLoading || loadingSubmission ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-8 text-sm text-[#57534E]">
            {ui(
              'Loading account verification standing...',
              'Inapakia hali ya uthibitishaji wa akaunti...',
              'Cargando estado de verificación...',
            )}
          </div>
        ) : !session ? (
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <div className="flex flex-wrap items-center gap-2">
                  <AccountVerificationStatusPill status="unverified" />
                  <span className="font-mono text-xs text-[#57534E]">
                    {ui(
                      'Paid Subscribers Verify Once',
                      'Waliojisajili Huthibitisha Mara Moja',
                      'Los Suscriptores Verifican Una Vez',
                    )}
                  </span>
                </div>
                <h2 className="mt-3 font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  {ui(
                    'Ready to become a Verified Counterparty?',
                    'Uko tayari kuwa Mshirika Aliyethibitishwa?',
                    '¿Listo para ser una Contraparte Verificada?',
                  )}
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                  {ui(
                    'Sign in to check your active subscription tier and submit your one-time verification profile as an Individual / Specialist, Company / Service Provider / Association, or Mine Operator / Licence Holder.',
                    'Ingia ili kuona mpango wako hai na kuwasilisha uthibitishaji wako wa mara moja kama Mtu Binafsi / Mtaalamu, Kampuni / Mtoa Huduma, au Mwendeshaji wa Mgodi / Mmiliki wa Leseni.',
                    'Inicie sesión para revisar su suscripción y enviar su perfil de verificación única como Particular, Empresa / Proveedor o Operador Minero.',
                  )}
                </p>
              </div>
              <div className="flex shrink-0 flex-wrap gap-2.5">
                <Link
                  to="/login"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Sign In', 'Ingia', 'Iniciar sesión')}</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/pricing"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#DDD4C4] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                >
                  <span>
                    {ui(
                      'Explore Subscription Plans',
                      'Tazama Mipango ya Usajili',
                      'Ver Planes de Suscripción',
                    )}
                  </span>
                </Link>
              </div>
            </div>
          </div>
        ) : gate.requiresPaidUpgrade ? (
          <PaidPublishingUpgradeCard
            contextLabel="Opportunities and Technical Services"
            accountState={accountState}
          />
        ) : gate.requiresOneTimeVerification ? (
          <OneTimeAccountVerificationCard
            profile={activeProfile}
            subscriptionTier={gate.subscription_tier}
            verificationStatus={gate.verification_status}
            activeListingsCount={gate.activeListingsCount}
            maxActiveListings={gate.maxActiveListings}
            contextLabel="Opportunities and Technical Services"
            latestSubmission={latestSubmission}
            onSubmitted={() => {
              void loadAccountVerificationContext()
              void refreshSubscription()
            }}
          />
        ) : (
          /* Verified Counterparty Confirmation Panel */
          <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-[#E6DFD3] pb-4">
              <AccountVerificationStatusPill status="verified" />
              <p className="font-sans text-sm font-semibold text-[#1C1917]">
                {tierLabel}
              </p>
            </div>

            <div className="mt-5 flex flex-col justify-between gap-6 lg:flex-row lg:items-center">
              <div className="max-w-3xl">
                <h2 className="font-display text-2xl font-medium text-[#1C1917] sm:text-3xl">
                  {ui(
                    'Your account is verified for direct publishing',
                    'Akaunti yako imethibitishwa kwa uchapishaji wa moja kwa moja',
                    'Su cuenta está verificada para publicación directa',
                  )}
                </h2>
                <p className="mt-2 font-sans text-sm leading-relaxed text-[#3F3F46] lg:text-[15px]">
                  {ui(
                    'Your one-time credibility review is complete. You can publish mining opportunities and services directly with no per-listing approval queue.',
                    'Uhakiki wako wa mara moja umekamilika. Sasa unaweza kuchapisha fursa za madini na huduma za kiufundi moja kwa moja bila foleni ya ukaguzi.',
                    'Su revisión única está completa. Puede publicar oportunidades y servicios mineros directamente sin cola de aprobación.',
                  )}
                </p>

                {myPublicSlug && (
                  <div className="mt-4 flex flex-wrap items-center gap-2.5">
                    <Link
                      to="/counterparty/$slug"
                      params={{ slug: myPublicSlug }}
                      className="inline-flex min-h-[36px] items-center gap-1.5 rounded-full border border-[#DDD4C4] bg-white px-3.5 py-1.5 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
                    >
                      <span>{ui('View Public Profile', 'Tazama Wasifu wa Umma', 'Ver Perfil Público')}</span>
                      <ExternalLink size={12} />
                    </Link>
                    <button
                      type="button"
                      onClick={async () => {
                        const ok = await copyTextToClipboard(
                          buildPublicCounterpartyUrl(myPublicSlug),
                        )
                        if (ok) setCopiedProfileLink(true)
                      }}
                      className={`inline-flex min-h-[36px] items-center gap-1.5 rounded-full border px-3.5 py-1.5 font-sans text-xs font-semibold transition ${
                        copiedProfileLink
                          ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                          : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                      }`}
                    >
                      {copiedProfileLink ? <Check size={12} /> : <Copy size={12} />}
                      <span>
                        {copiedProfileLink
                          ? ui('Copied', 'Imenakiliwa', 'Copiado')
                          : ui('Copy Profile Link', 'Nakili Kiungo cha Wasifu', 'Copiar Enlace')}
                      </span>
                    </button>
                  </div>
                )}

                {gate.reachedListingQuota && (
                  <p className="mt-3 rounded-xl border border-[#E6C57A] bg-[#FEF3C7] px-4 py-2.5 text-xs font-medium text-[#78350F]">
                    {ui(
                      `You are currently using all ${gate.maxActiveListings} active listing slots on Operator Pro. Archive an existing listing or upgrade to Institutional / JV Desk for unlimited active listings.`,
                      `Kwa sasa unatumia nafasi zote ${gate.maxActiveListings} za matangazo hai kwenye Operator Pro. Funga tangazo moja au boresha hadi Institutional / JV Desk kwa matangazo yasiyo na kikomo.`,
                      `Actualmente usa los ${gate.maxActiveListings} espacios activos de Operator Pro. Archive un anuncio o mejore a Institutional / JV Desk.`,
                    )}
                  </p>
                )}
              </div>

              <div className="flex shrink-0 flex-col gap-2.5 sm:flex-row lg:flex-col">
                <Link
                  to="/dashboard/opportunities"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12]"
                >
                  <Compass size={15} />
                  <span>{ui('Publish Opportunity', 'Chapisha Fursa', 'Publicar Oportunidad')}</span>
                </Link>
                <Link
                  to="/dashboard/services"
                  className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                >
                  <Wrench size={15} />
                  <span>{ui('Publish Service', 'Chapisha Huduma', 'Publicar Servicio')}</span>
                </Link>
              </div>
            </div>
          </section>
        )}
      </section>

      {/* 3-Column Custom Account Standing Model (hidden for verified accounts) */}
      {!isVerifiedUser && (
        <section className="border-t border-[#E4DDD0] bg-[#F3EFE6]">
          <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 xl:px-10">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {ui('Account Standing Lifecycle', 'Hatua za Hali ya Akaunti', 'Ciclo de Estado de Cuenta')}
              </p>
              <h2 className="mt-2 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
                {ui(
                  'Three clear standing states—no tiered bureaucracy',
                  'Hali tatu za uwazi—hakuna urasimu wa viwango',
                  'Tres estados claros—sin burocracia compleja',
                )}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                {ui(
                  'Standing is governed by two transparent signals: your active subscription tier (Explorer, Operator Pro, or Institutional / JV Desk) and your one-time account verification status.',
                  'Hali ya akaunti inaongozwa na vigezo viwili wazi: mpango wako hai (Explorer, Operator Pro au Institutional / JV Desk) na hali ya uthibitishaji wa akaunti yako mara moja.',
                  'El estado se rige por dos señales transparentes: su nivel de suscripción y el estado de su verificación única.',
                )}
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {/* State 1: Unverified Account */}
              <article className="flex flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <AccountVerificationStatusPill status="unverified" />
                    <span className="font-mono text-[11px] font-semibold text-[#7F1D1D]">
                      {ui('Step 01', 'Hatua 01', 'Paso 01')}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Unverified Account', 'Akaunti Haijathibitishwa', 'Cuenta Sin Verificar')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                    {ui(
                      'Default standing for new or view-only Explorer accounts. Browse the full Knowledge Desk and review public listing previews; upgrade to Operator Pro for Markets, GIS Map, and publishing.',
                      'Hali ya awali kwa akaunti mpya au za Explorer. Soma Dawati kamili la Maarifa na muhtasari wa fursa za umma; boresha hadi Operator Pro kwa Masoko, Ramani ya GIS na uchapishaji.',
                      'Estado predeterminado para cuentas nuevas o Explorer. Acceda a Conocimiento y vistas públicas; mejore a Operator Pro para Mercados, Mapa GIS y publicación.',
                    )}
                  </p>
                </div>
                <ul className="mt-5 space-y-2 border-t border-[#EAE4DA] pt-4 text-xs text-[#44403C]">
                  <li className="flex items-start gap-2">
                    <Check size={14} className="mt-0.5 shrink-0 text-[#7F1D1D]" />
                    <span>
                      {ui(
                        'Explorer accounts remain view-only (0 active listings).',
                        'Akaunti za Explorer zinabaki za kutazama pekee (matangazo 0 hai).',
                        'Las cuentas Explorer son de solo lectura (0 anuncios activos).',
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <Check size={14} className="mt-0.5 shrink-0 text-[#7F1D1D]" />
                    <span>
                      {ui(
                        'Upgrade to Operator Pro or Institutional / JV Desk to unlock one-time verification.',
                        'Boresha hadi Operator Pro au Institutional / JV Desk kufungua uthibitishaji wa mara moja.',
                        'Mejore a Operator Pro o Institutional / JV Desk para activar la verificación única.',
                      )}
                    </span>
                  </li>
                </ul>
              </article>

              {/* State 2: Verification Under Review */}
              <article className="flex flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <AccountVerificationStatusPill status="pending_review" />
                    <span className="font-mono text-[11px] font-semibold text-[#78350F]">
                      {ui('Step 02', 'Hatua 02', 'Paso 02')}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Verification Under Review', 'Uthibitishaji Unakaguliwa', 'Verificación en Revisión')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                    {ui(
                      'Paid subscribers submit role-specific credibility documents once. Our Admin Assessment Queue verifies identity, registration, or mineral licence records.',
                      'Waliojisajili huwasilisha nyaraka za uaminifu mara moja. Timu yetu ya ukaguzi huhakiki utambulisho, usajili au kumbukumbu za leseni za madini.',
                      'Los suscriptores envían sus documentos una sola vez para verificación de identidad, registro o licencias mineras.',
                    )}
                  </p>
                </div>
                <ul className="mt-5 space-y-2 border-t border-[#EAE4DA] pt-4 text-xs text-[#44403C]">
                  <li className="flex items-start gap-2">
                    <Clock size={14} className="mt-0.5 shrink-0 text-[#78350F]" />
                    <span>
                      {ui(
                        'Prepare and save draft listings while verification is in review.',
                        'Andaa na hifadhi rasimu za matangazo wakati ukaguzi unaendelea.',
                        'Prepare y guarde borradores mientras su verificación está en revisión.',
                      )}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <FileCheck2 size={14} className="mt-0.5 shrink-0 text-[#78350F]" />
                    <span>
                      {ui(
                        'If clarification is needed, admin notes appear directly on your verification card.',
                        'Ufafanuzi ukihitajika, maelezo ya msimamizi huonekana moja kwa moja kwenye ukurasa huu.',
                        'Si se requiere aclaración, las notas del administrador aparecen directamente aquí.',
                      )}
                    </span>
                  </li>
                </ul>
              </article>

              {/* State 3: Verified Counterparty */}
              <article className="flex flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <AccountVerificationStatusPill status="verified" />
                    <span className="font-mono text-[11px] font-semibold text-[#14532D]">
                      {ui('Step 03', 'Hatua 03', 'Paso 03')}
                    </span>
                  </div>
                  <h3 className="mt-4 font-display text-2xl font-medium text-[#1C1917]">
                    {ui('Verified Counterparty', 'Mshirika Aliyethibitishwa', 'Contraparte Verificada')}
                  </h3>
                  <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                    {ui(
                      'One-time credibility approved. Publish mining opportunities and services directly with a Verified Counterparty badge—zero per-listing wait.',
                      'Uthibitishaji wa mara moja umeidhinishwa. Chapisha fursa na huduma za madini moja kwa moja na beji ya Mshirika Aliyethibitishwa.',
                      'Credibilidad aprobada. Publique oportunidades y servicios directamente con insignia verificada y sin esperas.',
                    )}
                  </p>
                </div>
                <ul className="mt-5 space-y-2 border-t border-[#EAE4DA] pt-4 text-xs text-[#44403C]">
                  <li className="flex items-start gap-2">
                    <BadgeCheck size={14} className="mt-0.5 shrink-0 text-[#166534]" />
                    <span>
                      <strong className="text-[#1C1917]">Operator Pro:</strong>{' '}
                      {ui('up to 3 active listings and 25 monthly RFQs.', 'hadi matangazo 3 hai na maombi 25 ya nukuu kwa mwezi.', 'hasta 3 anuncios activos y 25 RFQs mensuales.')}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <BadgeCheck size={14} className="mt-0.5 shrink-0 text-[#166534]" />
                    <span>
                      <strong className="text-[#1C1917]">Institutional / JV Desk:</strong>{' '}
                      {ui('unlimited active listings, unlimited RFQs and NDA data rooms.', 'matangazo bila kikomo, maombi bila kikomo na vyumba vya NDA.', 'anuncios ilimitados, RFQs ilimitados y salas NDA.')}
                    </span>
                  </li>
                </ul>
              </article>
            </div>
          </div>
        </section>
      )}

      {/* Role-Specific Verification Requirements (hidden for already-verified accounts) */}
      {!isVerifiedUser && (
        <section className="border-t border-[#E4DDD0] bg-[#FAF8F5]">
          <div className="mx-auto w-full max-w-[1920px] px-4 py-12 sm:px-6 lg:px-8 xl:px-10">
            <div className="max-w-2xl">
              <p className="font-mono text-[11px] font-semibold uppercase tracking-[0.16em] text-[#B85D19]">
                {ui('Tailored Credibility Intake', 'Nyaraka Kulingana na Nafasi', 'Requisitos Según Perfil')}
              </p>
              <h2 className="mt-2 font-display text-3xl font-light text-[#1C1917] sm:text-4xl">
                {ui('Documents matched to your applicant profile', 'Nyaraka zinazolingana na wasifu wako', 'Documentos según su perfil de solicitante')}
              </h2>
              <p className="mt-2 text-sm leading-relaxed text-[#44403C]">
                {ui(
                  "Select the single profile that reflects how you operate. Documents are stored in encrypted private storage and reviewed exclusively by MineConnect's compliance desk.",
                  'Chagua wasifu unaowakilisha shughuli zako. Nyaraka zinahifadhiwa kwa usiri na usimbaji fiche na hukaguliwa na dawati la uzingatiaji la MineConnect pekee.',
                  'Seleccione el perfil que refleja su operación. Los documentos se almacenan de forma privada y cifrada exclusivamente para revisión de cumplimiento.',
                )}
              </p>
            </div>

            <div className="mt-8 grid grid-cols-1 gap-5 lg:grid-cols-3">
              {APPLICANT_CATEGORY_LIST.map((spec) => {
                const Icon = APPLICANT_ICONS[spec.id]
                return (
                  <article
                    key={spec.id}
                    className="flex flex-col justify-between rounded-2xl border border-[#E4DDD0] bg-[#F3EFE6]/60 p-6"
                  >
                    <div>
                      <div className="flex items-center gap-2.5">
                        <span className="inline-flex h-9 w-9 items-center justify-center rounded-xl border border-[#B85D19]/30 bg-[#FAF8F5] text-[#B85D19]">
                          <Icon size={18} />
                        </span>
                        <h3 className="font-display text-xl font-medium text-[#1C1917]">
                          {spec.label}
                        </h3>
                      </div>
                      <p className="mt-3 text-xs leading-relaxed text-[#44403C]">
                        {spec.subtitle}
                      </p>

                      <div className="mt-5 space-y-2.5 border-t border-[#E4DDD0] pt-4">
                        <span className="block font-mono text-[10.5px] font-semibold uppercase tracking-wider text-[#57534E]">
                          {ui('Verification Checklist', 'Orodha ya Nyaraka', 'Lista de Verificación')}
                        </span>
                        {spec.documents.map((doc) => (
                          <div
                            key={doc.slotKey}
                            className="rounded-xl border border-[#E4DDD0] bg-[#FAF8F5] p-3"
                          >
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-xs font-semibold text-[#1C1917]">
                                {doc.label}
                              </span>
                              <span
                                className={`shrink-0 rounded-full border px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase ${
                                  doc.required
                                    ? 'border-[#B85D19]/35 bg-[#B85D19]/10 text-[#B85D19]'
                                    : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                                }`}
                              >
                                {doc.required
                                  ? ui('Required', 'Lazima', 'Requerido')
                                  : ui('Optional', 'Hiari', 'Opcional')}
                              </span>
                            </div>
                            <p className="mt-1 text-[11px] leading-relaxed text-[#57534E]">
                              {doc.hint}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>
                  </article>
                )
              })}
            </div>
          </div>
        </section>
      )}

      {/* Regulatory Boundaries & Post-Publication Oversight */}
      <section className="border-t border-[#E4DDD0] bg-[#F3EFE6]">
        <div
          className={`mx-auto grid w-full max-w-[1920px] gap-8 px-4 py-14 sm:px-6 lg:px-8 xl:px-10 ${
            isVerifiedUser ? 'grid-cols-1' : 'lg:grid-cols-2'
          }`}
        >
          <div className="rounded-2xl border border-[#E4DDD0] bg-[#FAF8F5] p-6 sm:p-8">
            <div className="flex items-center gap-2 text-[#B85D19]">
              <ShieldCheck size={18} />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider">
                {ui(
                  'Regulatory Scope and Marketplace Integrity',
                  'Wigo wa Kisheria na Uaminifu wa Soko',
                  'Alcance Regulatorio e Integridad',
                )}
              </span>
            </div>
            <h2 className="mt-3 font-display text-3xl font-light text-[#1C1917]">
              {ui(
                'What verification covers—and what it does not',
                'Kinachofunikwa na uthibitishaji—na kisichofunikwa',
                'Qué cubre la verificación—y qué no cubre',
              )}
            </h2>
            <ul className="mt-5 space-y-3 text-sm leading-relaxed text-[#44403C]">
              {[
                ui(
                  'MineConnect verifies counterparty identity, registration, and submitted mineral right records—not geological reserves, assay grades, or commercial profitability.',
                  'MineConnect huthibitisha utambulisho, usajili na nyaraka za leseni zilizowasilishwa—si hifadhi ya madini ardhini, ubora wa sampuli wala faida ya kibiashara.',
                  'MineConnect verifica identidad, registro y derechos mineros presentados—no reservas geológicas, leyes de ensayo ni rentabilidad comercial.',
                ),
                ui(
                  'MineConnect is not a licensing authority, broker-dealer, escrow custodian, or legal advisor. Always verify licences directly with the Mining Commission of Tanzania.',
                  'MineConnect si mamlaka ya utoaji leseni, dalali wala mshauri wa kisheria. Thibitisha leseni moja kwa moja na Tume ya Madini Tanzania.',
                  'MineConnect no es autoridad minera, corredor, agente fiduciario ni asesor legal. Verifique siempre las licencias con Tume ya Madini.',
                ),
                ui(
                  'To keep the market clean after publication, administrators maintain post-publication oversight with the right to suspend any listing or revoke account verification upon confirmed misrepresentation.',
                  'Ili kulinda uaminifu wa soko baada ya uchapishaji, wasimamizi wana mamlaka ya kusitisha tangazo au kufuta uthibitishaji ikithibitika kuna taarifa za upotoshaji.',
                  'Para mantener la integridad tras la publicación, los administradores pueden suspender anuncios o revocar verificaciones ante falsedad comprobada.',
                ),
              ].map((item) => (
                <li key={item} className="flex items-start gap-2.5">
                  <CircleSlash size={16} className="mt-1 shrink-0 text-[#B85D19]" />
                  <span>{item}</span>
                </li>
              ))}
            </ul>
          </div>

          {!isVerifiedUser && (
            <div className="flex flex-col justify-between rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 sm:p-8">
              <div>
                <p className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#B85D19]">
                  {ui(
                    'Transparent Publishing Entitlements',
                    'Haki za Uchapishaji zilizo Wazi',
                    'Derechos de Publicación Transparentes',
                  )}
                </p>
                <h3 className="mt-3 font-display text-3xl font-light text-[#1C1917]">
                  {ui(
                    'Activate a plan and verify once',
                    'Washa mpango na uthibitishe mara moja',
                    'Active un plan y verifique una vez',
                  )}
                </h3>
                <p className="mt-3 text-sm leading-relaxed text-[#44403C]">
                  {ui(
                    'Choose Operator Pro for up to 3 active listings and 25 monthly RFQs, or Institutional / JV Desk for unlimited active listings, unlimited RFQs, and full NDA data rooms.',
                    'Chagua Operator Pro kwa hadi matangazo 3 hai na maombi 25 ya nukuu kwa mwezi, au Institutional / JV Desk kwa matangazo na maombi yasiyo na kikomo pamoja na vyumba vya NDA.',
                    'Elija Operator Pro para hasta 3 anuncios activos y 25 RFQs mensuales, o Institutional / JV Desk para publicaciones ilimitadas y salas de datos NDA.',
                  )}
                </p>
              </div>
              <div className="mt-8 flex flex-wrap gap-3">
                <Link
                  to="/pricing"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-sm font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('View Subscription Plans', 'Tazama Mipango ya Usajili', 'Ver Planes de Suscripción')}</span>
                  <ArrowRight size={15} />
                </Link>
                <Link
                  to="/dashboard"
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-5 py-2.5 text-sm font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                >
                  <span>{ui('Open Workspace Dashboard', 'Fungua Dashibodi ya Kazi', 'Abrir Panel de Trabajo')}</span>
                </Link>
              </div>
            </div>
          )}
        </div>
      </section>
    </div>
  )
}
