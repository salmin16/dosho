import { createFileRoute, Link, useNavigate } from '@tanstack/react-router'
import { useCallback, useEffect, useMemo, useState } from 'react'
import {
  ArrowRight,
  BadgeCheck,
  Clock,
  Crosshair,
  Info,
  MapPin,
  RotateCcw,
  Sparkles,
} from 'lucide-react'
import {
  MINERALS,
  OPPORTUNITY_TYPES,
  PROJECTS,
  STAGES,
  type Mineral,
  type OpportunityType,
  type Project,
} from '../data/fixtures'
import {
  TANZANIA_REGION_LIST,
  getDistrictsForRegion,
} from '../data/tanzaniaDistricts'
import { resolveRegionMetadata } from '../data/tanzaniaRegionsGeoJson'
import TanzaniaMap, { MapLegend } from '../components/TanzaniaMap'
import TenementDossierGate from '../components/TenementDossierGate'
import TierAccessGate from '../components/TierAccessGate'
import { VerifiedCounterpartyBadge } from '../components/VerificationBadge'
import CounterpartyAlertButton from '../components/CounterpartyAlertButton'
import CounterpartyAvatar from '../components/CounterpartyAvatar'
import { buildCounterpartyProfileId } from '../lib/counterpartyFollows'
import {
  buildLiveOpportunityDossier,
  buildLiveProjectDossier,
  type CounterpartyDossierData,
} from '../lib/counterpartyDossier'
import { img } from '../lib/img'
import { formatOpportunityCategory } from '../lib/opportunityCategories'
import { fetchApprovedPublicOpportunities, useAuthState } from '../lib/supabaseAuth'
import { useSubscription } from '../lib/subscriptions'
import {
  matchesDistrictFilter,
  parseAndValidateTanzaniaCoordinates,
  resolveMapCoordinatesForItems,
  type CoordinatePrecision,
} from '../lib/tanzaniaCoordinates'
import { useI18n } from '../i18n'
import { formatCurrencyFromUsd } from '../lib/currency'
import {
  compareListingsByPriorityAndDeadline,
  formatListingTimelineLabel,
  getPriorityBadgeLabel,
  isListingExpired,
  resolveListingPriorityRank,
} from '../lib/listingLifecycle'
import type { UserListedProject, UserOpportunityRecord } from '../types/database'

export const Route = createFileRoute('/map')({
  head: () => ({ meta: [{ title: 'Tanzania Regional GIS Map (Mikoa) — MineConnect' }] }),
  component: MapPage,
})

interface MappedCatalogItem {
  project: Project
  precision: CoordinatePrecision
  precisionLabel: 'Exact GPS coordinates' | 'District-level location'
  liveDossier?: CounterpartyDossierData
  isLiveRecord?: boolean
  priorityRank?: 1 | 2 | 3
  priorityBadge?: string | null
  timelineLabel?: string | null
  isExpiringSoon?: boolean
}

function liveOpportunityToProject(opp: UserOpportunityRecord): {
  project: Project
  hasExactGps: boolean
} {
  const details =
    opp.structured_details && typeof opp.structured_details === 'object'
      ? (opp.structured_details as Record<string, unknown>)
      : null

  const regionFromDetails =
    typeof details?.region === 'string' && details.region.trim()
      ? details.region.trim()
      : opp.location.split(',').pop()?.trim() || 'Geita'
  const districtFromDetails =
    typeof details?.district === 'string' && details.district.trim()
      ? details.district.trim()
      : opp.location.split(',')[0]?.trim() || regionFromDetails

  let lat = 0
  let lng = 0
  let hasExactGps = false

  if (
    typeof details?.latitude === 'number' &&
    typeof details?.longitude === 'number'
  ) {
    const check = parseAndValidateTanzaniaCoordinates(
      `${details.latitude}, ${details.longitude}`,
    )
    if (check.ok) {
      lat = check.lat
      lng = check.lng
      hasExactGps = true
    }
  } else if (typeof details?.coordinates === 'string' && details.coordinates.trim()) {
    const check = parseAndValidateTanzaniaCoordinates(details.coordinates)
    if (check.ok) {
      lat = check.lat
      lng = check.lng
      hasExactGps = true
    }
  }

  const rawCommodity =
    typeof details?.primaryCommodity === 'string'
      ? details.primaryCommodity
      : typeof details?.commodity === 'string'
        ? details.commodity
        : 'Gold'
  const matchedMineral =
    MINERALS.find((m) => m.toLowerCase() === rawCommodity.toLowerCase()) ?? 'Gold'

  const catLabel = formatOpportunityCategory(opp)
  const mappedType: OpportunityType =
    opp.category === 'Tender'
      ? 'Tenders opportunity in mine sites'
      : opp.category === 'Consultancy'
        ? 'Service provision opportunities'
        : opp.category === 'Grant'
          ? 'Exploration opportunity'
          : opp.category === 'Internship'
            ? 'Technical personnel (Engineers and Technicians)'
            : opp.category === 'Others'
              ? 'Others'
              : 'Joint venture'

  const imageKey =
    matchedMineral === 'Tanzanite'
      ? 'tanzanite'
      : matchedMineral === 'Copper' || matchedMineral === 'Nickel'
        ? 'copper'
        : matchedMineral === 'Graphite' || matchedMineral === 'Coal'
          ? 'graphite'
          : 'gold'

  return {
    hasExactGps,
    project: {
      id: `LIVE-OPP-${opp.id}`,
      title: opp.title,
      minerals: [matchedMineral as Mineral],
      type: mappedType,
      transactionStatus: `Live Verified · ${catLabel}`,
      region: regionFromDetails,
      district: districtFromDetails,
      lat,
      lng,
      locationDisclosure: hasExactGps ? 'Exact on NDA' : 'Approximate',
      licence: {
        type:
          typeof details?.mineralRightType === 'string' &&
          (['PML', 'PL', 'ML', 'SML'] as const).includes(
            details.mineralRightType as 'PML' | 'PL' | 'ML' | 'SML',
          )
            ? (details.mineralRightType as 'PML' | 'PL' | 'ML' | 'SML')
            : 'PML',
        reference:
          typeof details?.licenceReference === 'string' && details.licenceReference
            ? details.licenceReference
            : opp.reference_code,
        status: 'Active',
        issued: opp.created_at.slice(0, 10),
        expires: opp.deadline,
      },
      areaHa: 0,
      stage: 'Early exploration',
      summary: opp.description,
      highlights: opp.requirements ?? [],
      evidence: [],
      infrastructure: { access: 'Regional road', power: 'Grid / diesel', water: 'Local' },
      investmentUsd: opp.compensation_usd || 0,
      dealTypes: [catLabel],
      documents: [],
      verification: {
        level: opp.approved || opp.status === 'active' ? 2 : 1,
        checkedOn: opp.created_at.slice(0, 10),
        checkedBy: 'MineConnect Verification Desk',
        scope: ['Verified Counterparty'],
        notVerified: [],
      },
      owner: {
        name: opp.organization,
        kind: 'Verified Counterparty',
        memberSince: opp.created_at.slice(0, 4),
      },
      image: imageKey,
      listedOn: opp.created_at.slice(0, 10),
      updatedOn: opp.updated_at.slice(0, 10),
      enquiries: 0,
    },
  }
}

function liveProjectToProject(proj: UserListedProject): {
  project: Project
  hasExactGps: boolean
} {
  const matchedMineral =
    MINERALS.find((m) => m.toLowerCase() === proj.mineral.toLowerCase()) ?? 'Gold'
  const imageKey =
    matchedMineral === 'Tanzanite'
      ? 'tanzanite'
      : matchedMineral === 'Copper' || matchedMineral === 'Nickel'
        ? 'copper'
        : matchedMineral === 'Graphite' || matchedMineral === 'Coal'
          ? 'graphite'
          : 'gold'

  return {
    hasExactGps: false,
    project: {
      id: `LIVE-PRJ-${proj.id}`,
      title: proj.title,
      minerals: [matchedMineral as Mineral],
      type: 'Joint venture',
      transactionStatus: 'Verified Member Project',
      region: proj.region,
      district: proj.region,
      lat: 0,
      lng: 0,
      locationDisclosure: 'Approximate',
      licence: {
        type:
          (['PML', 'PL', 'ML', 'SML', 'Processing Licence'] as const).includes(
            proj.licence_type as 'PML' | 'PL' | 'ML' | 'SML' | 'Processing Licence',
          )
            ? (proj.licence_type as 'PML' | 'PL' | 'ML' | 'SML' | 'Processing Licence')
            : 'PML',
        reference: proj.licence_reference,
        status: 'Active',
        issued: proj.created_at.slice(0, 10),
        expires: proj.created_at.slice(0, 10),
      },
      areaHa: 0,
      stage: 'Early exploration',
      summary: proj.summary,
      highlights: [],
      evidence: [],
      infrastructure: { access: 'Regional', power: 'Grid / diesel', water: 'Local' },
      investmentUsd: proj.investment_usd || 0,
      dealTypes: ['Joint Venture'],
      documents: [],
      verification: {
        level: proj.approved || proj.status === 'VERIFIED' ? 2 : 1,
        checkedOn: proj.created_at.slice(0, 10),
        checkedBy: 'MineConnect Verification Desk',
        scope: ['Verified Counterparty'],
        notVerified: [],
      },
      owner: {
        name: `${proj.region} Licence Holder`,
        kind: 'Verified Counterparty',
        memberSince: proj.created_at.slice(0, 4),
      },
      image: imageKey,
      listedOn: proj.created_at.slice(0, 10),
      updatedOn: proj.updated_at.slice(0, 10),
      enquiries: 0,
    },
  }
}

function MapPage() {
  const { t, tv, lang, localizeProject } = useI18n()
  const { session, isAdmin, loading: authLoading } = useAuthState()
  const {
    isPaidActive,
    canAccessMap,
    accountState,
    subscriptionTier,
    loading: subLoading,
  } = useSubscription()
  const formatUsd = formatCurrencyFromUsd
  const navigate = useNavigate()

  // Strictly isolated local GIS filter state — immune to live market/FX background ticks
  const [mineral, setMineral] = useState('')
  const [type, setType] = useState('')
  const [stage, setStage] = useState('')
  const [selectedRegion, setSelectedRegion] = useState<string | null>(null)
  const [selectedDistrict, setSelectedDistrict] = useState<string>('')
  const [selectedId, setSelectedId] = useState<string | null>(PROJECTS[0].id)
  const [liveOpps, setLiveOpps] = useState<UserOpportunityRecord[]>([])
  const [liveProjects, setLiveProjects] = useState<UserListedProject[]>([])
  const [activeLiveDossier, setActiveLiveDossier] =
    useState<CounterpartyDossierData | null>(null)

  useEffect(() => {
    if (authLoading || !session || (!isAdmin && (subLoading || !canAccessMap))) {
      setLiveOpps([])
      setLiveProjects([])
      return
    }
    let active = true
    void fetchApprovedPublicOpportunities().then((res) => {
      if (!active) return
      // Exclude expired posts and redacted procurement tenders from GIS map pins;
      // rank deterministically by Subscription Tier Priority -> Timed Deadlines -> Newest
      setLiveOpps(
        res.opportunities
          .filter(
            (opp) =>
              !isListingExpired(opp) &&
              !opp.is_redacted_tender &&
              !(
                opp.structured_details &&
                typeof opp.structured_details === 'object' &&
                (opp.structured_details as Record<string, unknown>).redacted === true
              ),
          )
          .sort(compareListingsByPriorityAndDeadline),
      )
      setLiveProjects(res.projects)
    })
    return () => {
      active = false
    }
  }, [authLoading, session, isAdmin, subLoading, canAccessMap, isPaidActive, subscriptionTier])

  // Whenever Region changes (via dropdown, polygon click, or Reset), cleanly reset District
  const handleRegionChange = useCallback((nextRegion: string | null) => {
    setSelectedRegion(nextRegion)
    setSelectedDistrict('')
  }, [])

  const availableDistricts = useMemo(
    () => (selectedRegion ? getDistrictsForRegion(selectedRegion) : []),
    [selectedRegion],
  )

  // Combine live subscriber priority listings first + fixture projects, resolving exact GPS vs District-level pins
  const mappedCatalog = useMemo<MappedCatalogItem[]>(() => {
    const rawEntries: Array<{
      id: string
      region: string
      district: string
      lat: number
      lng: number
      hasExactGps: boolean
      project: Project
      liveDossier?: CounterpartyDossierData
      isLiveRecord?: boolean
      priorityRank?: 1 | 2 | 3
      priorityBadge?: string | null
      timelineLabel?: string | null
      isExpiringSoon?: boolean
    }> = [
      ...liveOpps.map((opp) => {
        const converted = liveOpportunityToProject(opp)
        const timelineInfo = formatListingTimelineLabel(opp, lang)
        return {
          id: converted.project.id,
          region: converted.project.region,
          district: converted.project.district,
          lat: converted.project.lat,
          lng: converted.project.lng,
          hasExactGps: converted.hasExactGps,
          project: converted.project,
          liveDossier: buildLiveOpportunityDossier(opp),
          isLiveRecord: true,
          priorityRank: resolveListingPriorityRank(opp),
          priorityBadge: getPriorityBadgeLabel(opp, lang),
          timelineLabel: timelineInfo.shortLabel,
          isExpiringSoon: timelineInfo.isExpiringSoon,
        }
      }),
      ...liveProjects.map((proj) => {
        const converted = liveProjectToProject(proj)
        return {
          id: converted.project.id,
          region: converted.project.region,
          district: converted.project.district,
          lat: converted.project.lat,
          lng: converted.project.lng,
          hasExactGps: converted.hasExactGps,
          project: converted.project,
          liveDossier: buildLiveProjectDossier(proj),
          isLiveRecord: true,
          priorityRank: 3 as const,
        }
      }),
      ...PROJECTS.map((p) => ({
        id: p.id,
        region: p.region,
        district: p.district,
        lat: p.lat,
        lng: p.lng,
        hasExactGps: p.locationDisclosure === 'Exact on NDA',
        project: p,
        priorityRank: 3 as const,
      })),
    ]

    const resolvedCoords = resolveMapCoordinatesForItems(rawEntries)

    return rawEntries.map((entry) => {
      const coord = resolvedCoords.get(entry.id)
      const lat = coord ? coord.lat : entry.lat
      const lng = coord ? coord.lng : entry.lng
      return {
        project: {
          ...entry.project,
          lat,
          lng,
        },
        precision: coord?.precision ?? 'district_level',
        precisionLabel: coord?.precisionLabel ?? 'District-level location',
        liveDossier: entry.liveDossier,
        isLiveRecord: entry.isLiveRecord,
        priorityRank: entry.priorityRank,
        priorityBadge: entry.priorityBadge,
        timelineLabel: entry.timelineLabel,
        isExpiringSoon: entry.isExpiringSoon,
      }
    })
  }, [liveOpps, liveProjects, lang])

  const filteredCatalog = useMemo(
    () =>
      mappedCatalog.filter(({ project: p }) => {
        if (mineral && !p.minerals.includes(mineral as never)) return false
        if (type && p.type !== type) return false
        if (stage && p.stage !== stage) return false
        if (
          selectedRegion &&
          p.region.toLowerCase() !== selectedRegion.toLowerCase()
        ) {
          return false
        }
        if (
          selectedDistrict &&
          !matchesDistrictFilter(p.district, selectedDistrict)
        ) {
          return false
        }
        return true
      }),
    [mappedCatalog, mineral, type, stage, selectedRegion, selectedDistrict],
  )

  const mapProjects = useMemo(
    () => filteredCatalog.map((item) => item.project),
    [filteredCatalog],
  )

  const currentItem =
    filteredCatalog.find((item) => item.project.id === selectedId) ??
    filteredCatalog[0]
  const current = currentItem
    ? currentItem.isLiveRecord
      ? currentItem.project
      : localizeProject(currentItem.project)
    : undefined

  const activeRegionMeta = useMemo(
    () => (selectedRegion ? resolveRegionMetadata(selectedRegion) : null),
    [selectedRegion],
  )

  const hasActiveFilters = Boolean(
    mineral || type || stage || selectedRegion || selectedDistrict,
  )

  const handleClearAllFilters = () => {
    setMineral('')
    setType('')
    setStage('')
    setSelectedRegion(null)
    setSelectedDistrict('')
  }

  // Strict authentication + subscription tier enforcement:
  // 1) Unauthenticated visitors are routed uniformly by `__root.tsx` to the stacked MineConnect auth/account card (`/signup` / `/login`).
  // 2) Signed-in members require Operator Pro or Institutional / JV Desk (or Admin).
  if (authLoading || !session || subLoading) {
    return (
      <div className="min-h-[100dvh] w-full max-w-full overflow-x-hidden bg-[#F3EFE6] pb-20 pt-[88px] text-[#1C1917]">
        <div className="mx-auto w-full max-w-[1920px] px-4 py-10 sm:px-6 lg:px-8 xl:px-10">
          <div className="mx-auto h-72 max-w-md animate-pulse rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5]" />
        </div>
      </div>
    )
  }

  if (!isAdmin && !canAccessMap) {
    return <TierAccessGate feature="map" accountState={accountState} />
  }

  return (
    <div className="relative min-h-[100dvh] overflow-x-hidden bg-ink pb-12 pt-[72px] text-paper">
      <div className="contours absolute inset-0" aria-hidden />
      <div className="relative mx-auto w-full max-w-[1920px] px-4 py-7 sm:px-6 sm:py-10 lg:px-8 xl:px-10">
        {/* Full-Width Header & Dependent GIS Filter Toolbar */}
        <div className="flex w-full min-w-0 flex-col gap-5">
          <div className="w-full min-w-0">
            <p className="eyebrow mb-2 text-gold sm:mb-2.5">
              {t('mapPage.eyebrow')} · 31 MIKOA ADM1 GIS
            </p>
            <h1 className="w-full max-w-5xl font-display break-words text-3xl font-light leading-[1.08] tracking-tight text-white text-balance sm:text-4xl lg:text-5xl">
              {t('mapPage.title')}
            </h1>
          </div>

          <div className="grid w-full min-w-0 grid-cols-2 gap-2.5 sm:grid-cols-3 lg:grid-cols-5">
            <DarkSelect
              value={selectedRegion ?? ''}
              onChange={(val) => handleRegionChange(val || null)}
              label="All Regions (Mkoa)"
              options={TANZANIA_REGION_LIST}
            />
            <select
              value={selectedDistrict}
              disabled={!selectedRegion}
              onChange={(e) => setSelectedDistrict(e.target.value)}
              aria-label="Filter by District (Wilaya)"
              className="h-10 min-w-0 w-full truncate rounded-md border border-paper/15 bg-ink-2 px-2.5 text-xs text-paper outline-none focus:border-gold disabled:cursor-not-allowed disabled:opacity-50 sm:h-11 sm:px-3 sm:text-sm"
            >
              <option value="">
                {selectedRegion ? `All Districts (${selectedRegion})` : 'Select region first'}
              </option>
              {availableDistricts.map((dist) => (
                <option key={dist} value={dist}>
                  {dist}
                </option>
              ))}
            </select>
            <DarkSelect
              value={mineral}
              onChange={setMineral}
              label={t('mapPage.allMinerals')}
              options={MINERALS}
              renderOption={tv}
            />
            <DarkSelect
              value={type}
              onChange={setType}
              label={t('mapPage.allTypes')}
              options={OPPORTUNITY_TYPES}
              renderOption={tv}
            />
            <DarkSelect
              value={stage}
              onChange={setStage}
              label={t('mapPage.allStages')}
              options={STAGES}
              renderOption={tv}
            />
          </div>
        </div>

        {/* Active Filter Context Strip */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 text-xs text-paper/65">
          <p className="font-mono tabular-nums">
            Showing <strong className="text-gold">{filteredCatalog.length}</strong> mapped{' '}
            {filteredCatalog.length === 1 ? 'listing' : 'listings'}
            {selectedRegion ? ` in ${selectedRegion}` : ' across Tanzania'}
            {selectedDistrict ? ` · ${selectedDistrict}` : ''}
          </p>
          {hasActiveFilters && (
            <button
              type="button"
              onClick={handleClearAllFilters}
              className="inline-flex items-center gap-1.5 font-mono text-[11px] font-semibold text-gold hover:underline"
            >
              <RotateCcw size={12} /> Reset map filters
            </button>
          )}
        </div>

        {/* Balanced 2-Column GIS Layout (~69% Expanded Map Canvas / ~31% Inspection Panel) */}
        <div className="mt-5 grid min-w-0 grid-cols-1 gap-6 lg:grid-cols-[minmax(0,2.2fr)_minmax(340px,1fr)]">
          {/* Left: Expanded Interactive Tanzania Regional GIS Map Canvas */}
          <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-paper/10 bg-paper/[0.02] p-2.5 sm:p-4">
            <TanzaniaMap
              projects={mapProjects}
              selectedId={current?.id}
              onSelect={setSelectedId}
              selectedRegion={selectedRegion}
              onSelectRegion={handleRegionChange}
              variant="dark"
              className="w-full"
              heightClass="h-[380px] sm:h-[520px] lg:h-[68vh] lg:min-h-[580px] lg:max-h-[820px]"
            />
            <div className="flex flex-wrap items-center justify-between gap-2.5 px-1 pt-3 sm:px-2">
              <MapLegend dark />
              <span className="flex items-center gap-1.5 text-[11px] text-paper/45">
                <Info size={12} className="shrink-0" />
                <span>{t('mapPage.outlineNote')}</span>
              </span>
            </div>
          </div>

          {/* Right: Active Listing Card & Clickable Mapped-Items List */}
          <aside className="min-w-0 max-w-full space-y-4">
            {activeRegionMeta && (
              <div className="min-w-0 max-w-full overflow-hidden rounded-xl border border-gold/35 bg-ink-2 p-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="min-w-0 break-words font-mono text-[10px] uppercase tracking-wider text-gold">
                    {activeRegionMeta.regionCode} · {activeRegionMeta.zone}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRegionChange(null)}
                    className="shrink-0 font-mono text-[10px] text-paper/65 underline hover:text-gold"
                  >
                    All Regions
                  </button>
                </div>
                <h3 className="font-display mt-1 break-words text-xl font-medium text-paper">
                  Mkoa wa {activeRegionMeta.shapeName}
                  {selectedDistrict ? ` · ${selectedDistrict}` : ''}
                </h3>
                <p className="mt-1 break-words font-mono text-[11px] text-paper/70">
                  Regional HQ: {activeRegionMeta.capital} · Est. Active Licences: ~
                  {activeRegionMeta.activeLicencesEstimate}
                </p>
              </div>
            )}

            {current && currentItem ? (
              <div className="min-w-0 max-w-full rounded-xl border border-paper/12 bg-ink-2">
                <img
                  src={img(current.image, 720)}
                  alt={current.title}
                  className="aspect-[16/9] w-full rounded-t-xl object-cover"
                />
                <div className="min-w-0 p-4 sm:p-5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-mono text-[10px] tracking-[0.14em] text-paper/55">
                      {current.licence.reference || current.id}
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      <VerifiedCounterpartyBadge size="sm" />
                      <CounterpartyAlertButton
                        counterpartyId={
                          currentItem.liveDossier?.counterpartyId ||
                          buildCounterpartyProfileId({ name: current.owner.name })
                        }
                        counterpartyName={current.owner.name}
                        counterpartyRole={current.owner.kind}
                        counterpartyKind="opportunity_issuer"
                        size="xs"
                      />
                    </div>
                  </div>

                  <h2 className="font-display mt-2.5 break-words text-xl leading-snug text-paper sm:text-2xl">
                    {current.title}
                  </h2>

                  {currentItem.liveDossier?.counterpartyAvatarUrl && (
                    <div className="mt-2 flex items-center gap-2 text-xs text-paper/80">
                      <CounterpartyAvatar
                        src={currentItem.liveDossier.counterpartyAvatarUrl}
                        name={current.owner.name}
                        size="xs"
                      />
                      <span className="truncate font-medium">{current.owner.name}</span>
                    </div>
                  )}

                  <p className="mt-2 flex items-center gap-1.5 break-words text-xs text-paper/75 sm:text-sm">
                    <MapPin size={14} className="shrink-0 text-gold" />
                    <span className="min-w-0 break-words">
                      {current.district}, {current.region}
                    </span>
                  </p>

                  {/* Coordinate Precision, Subscriber Priority & Timeline Indicators */}
                  <div className="mt-2.5 flex flex-wrap items-center gap-2">
                    {currentItem.priorityBadge && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-gold/55 bg-gold/20 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-gold">
                        <Sparkles size={10} />
                        {currentItem.priorityBadge}
                      </span>
                    )}
                    {currentItem.timelineLabel && (
                      <span className="inline-flex items-center gap-1 rounded-full border border-paper/20 bg-paper/10 px-2.5 py-0.5 font-mono text-[10px] font-semibold text-paper/85 tabular-nums">
                        <Clock size={10} className="text-gold" />
                        {currentItem.timelineLabel}
                      </span>
                    )}
                    <span
                      className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold ${
                        currentItem.precision === 'exact_gps'
                          ? 'border-moss/50 bg-moss/20 text-[#9de4b4]'
                          : 'border-gold/35 bg-gold/10 text-gold'
                      }`}
                    >
                      <Crosshair size={11} />
                      {currentItem.precisionLabel}
                    </span>
                    <span className="font-mono text-[10.5px] text-paper/55 tabular-nums">
                      {current.lat.toFixed(4)}, {current.lng.toFixed(4)}
                    </span>
                  </div>

                  <dl className="mt-4 grid grid-cols-2 gap-3 border-t border-paper/10 pt-3.5 text-sm">
                    <div className="min-w-0">
                      <dt className="eyebrow !text-[10px] text-paper/45">
                        {t('mapPage.mineral')}
                      </dt>
                      <dd className="mt-0.5 break-words text-paper">
                        {current.minerals.map(tv).join(', ')}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="eyebrow !text-[10px] text-paper/45">
                        {t('mapPage.seeking')}
                      </dt>
                      <dd className="mt-0.5 font-semibold text-gold tabular-nums">
                        {current.investmentUsd > 0
                          ? formatUsd(current.investmentUsd)
                          : 'Per Tender Schedule'}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="eyebrow !text-[10px] text-paper/45">
                        {t('mapPage.licence')}
                      </dt>
                      <dd className="mt-0.5 break-words text-paper">
                        {tv(current.licence.type)}
                      </dd>
                    </div>
                    <div className="min-w-0">
                      <dt className="eyebrow !text-[10px] text-paper/45">
                        {t('mapPage.stage')}
                      </dt>
                      <dd className="mt-0.5 break-words text-paper">
                        {tv(current.stage)}
                      </dd>
                    </div>
                  </dl>

                  {currentItem.liveDossier ? (
                    <button
                      type="button"
                      onClick={() => setActiveLiveDossier(currentItem.liveDossier!)}
                      className="btn-primary mt-5 flex w-full items-center justify-center gap-2"
                    >
                      <span className="truncate">View Opportunity Details</span>
                      <ArrowRight size={16} className="shrink-0" />
                    </button>
                  ) : (
                    <Link
                      to="/opportunities/$projectId"
                      params={{ projectId: current.id }}
                      className="btn-primary mt-5 flex w-full max-w-full items-center justify-center gap-2"
                    >
                      <span className="truncate">{t('mapPage.viewProject')}</span>
                      <ArrowRight size={16} className="shrink-0" />
                    </Link>
                  )}
                </div>
              </div>
            ) : (
              <div className="rounded-xl border border-dashed border-paper/20 p-6 text-center text-sm text-paper/60 sm:p-8">
                {t('mapPage.adjustFilters')}
              </div>
            )}

            {/* Clickable Mapped-Items List */}
            <div className="overflow-hidden rounded-xl border border-paper/10 bg-ink-2/60">
              <div className="flex items-center justify-between border-b border-paper/10 px-4 py-2.5 font-mono text-[10.5px] uppercase tracking-wider text-paper/55 tabular-nums">
                <span>Mapped Listings ({filteredCatalog.length})</span>
                <span>Click to inspect</span>
              </div>
              <ul className="max-h-80 w-full max-w-full divide-y divide-paper/10 overflow-y-auto">
                {filteredCatalog.map((item) => {
                  const p = item.isLiveRecord
                    ? item.project
                    : localizeProject(item.project)
                  const isActive = p.id === current?.id
                  return (
                    <li key={p.id} className="min-w-0">
                      <button
                        type="button"
                        onClick={() => {
                          setSelectedId(p.id)
                          if (selectedRegion !== p.region) {
                            setSelectedRegion(p.region)
                            setSelectedDistrict('')
                          }
                        }}
                        className={`flex w-full max-w-full items-center justify-between gap-3 px-4 py-3 text-left text-sm transition hover:bg-paper/5 ${
                          isActive ? 'bg-paper/[0.08] text-gold' : 'text-paper/85'
                        }`}
                      >
                        <div className="min-w-0 flex-1">
                          <span className="block truncate font-medium">{p.title}</span>
                          <span className="mt-0.5 block truncate font-mono text-[10px] text-paper/50">
                            {p.district}, {p.region} · {item.timelineLabel || item.precisionLabel}
                          </span>
                        </div>
                        <div className="flex shrink-0 items-center gap-1.5">
                          {item.priorityRank && item.priorityRank <= 2 && (
                            <span className="inline-flex items-center gap-1 rounded-full border border-gold/55 bg-gold/20 px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-gold">
                              <Sparkles size={9} className="shrink-0" />
                              {item.priorityRank === 1 ? 'JV Priority' : 'Pro Priority'}
                            </span>
                          )}
                          <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[#B85D19]/40 bg-[#FAF8F5] px-2 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wider text-[#B85D19]">
                            <BadgeCheck size={10} className="shrink-0" />
                            Verified
                          </span>
                        </div>
                      </button>
                    </li>
                  )
                })}
              </ul>
            </div>
          </aside>
        </div>
      </div>

      {activeLiveDossier && (
        <TenementDossierGate
          variant="modal"
          dossier={activeLiveDossier}
          onTriggerRfq={() => navigate({ to: '/services' })}
          rfqButtonLabel="Request Quote via Services Desk"
          onClose={() => setActiveLiveDossier(null)}
        />
      )}
    </div>
  )
}

function DarkSelect({
  value,
  onChange,
  label,
  options,
  renderOption,
}: {
  value: string
  onChange: (v: string) => void
  label: string
  options: readonly string[]
  renderOption?: (o: string) => string
}) {
  return (
    <select
      value={value}
      onChange={(e) => onChange(e.target.value)}
      aria-label={label}
      className="h-10 min-w-0 w-full truncate rounded-md border border-paper/15 bg-ink-2 px-2.5 text-xs text-paper outline-none focus:border-gold sm:h-11 sm:px-3 sm:text-sm"
    >
      <option value="">{label}</option>
      {options.map((o) => (
        <option key={o} value={o}>
          {renderOption ? renderOption(o) : o}
        </option>
      ))}
    </select>
  )
}
