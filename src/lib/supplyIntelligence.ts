import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import type {
  DistrictActivityRow,
  NetworkSupplyIntelligencePayload,
  RegionalActivityRow,
} from '../types/database'

const EMPTY_PAYLOAD: NetworkSupplyIntelligencePayload = {
  counters: {
    verified_counterparties: 0,
    active_opportunities: 0,
    active_services: 0,
    regions_covered: 0,
  },
  access: {
    district_unlocked: false,
    can_export: false,
  },
  regional_summary: [],
  district_breakdown: [],
  generated_at: new Date().toISOString(),
}

function normalizeRegionalRow(raw: unknown): RegionalActivityRow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (typeof r.region !== 'string' || !r.region.trim()) return null
  return {
    region: r.region.trim(),
    active_opportunities: Math.max(0, Number(r.active_opportunities ?? 0)),
    procurement_tenders: Math.max(0, Number(r.procurement_tenders ?? 0)),
    verified_services: Math.max(0, Number(r.verified_services ?? 0)),
    total_activity: Math.max(0, Number(r.total_activity ?? 0)),
  }
}

function normalizeDistrictRow(raw: unknown): DistrictActivityRow | null {
  if (!raw || typeof raw !== 'object') return null
  const r = raw as Record<string, unknown>
  if (
    typeof r.region !== 'string' ||
    !r.region.trim() ||
    typeof r.district !== 'string' ||
    !r.district.trim()
  ) {
    return null
  }
  return {
    region: r.region.trim(),
    district: r.district.trim(),
    active_opportunities: Math.max(0, Number(r.active_opportunities ?? 0)),
    asset_opportunities: Math.max(0, Number(r.asset_opportunities ?? 0)),
    procurement_tenders: Math.max(0, Number(r.procurement_tenders ?? 0)),
    verified_services: Math.max(0, Number(r.verified_services ?? 0)),
    total_activity: Math.max(0, Number(r.total_activity ?? 0)),
  }
}

/**
 * Fetches live network counters and tier-gated regional / district supply intelligence
 * from `public.get_network_supply_intelligence()` in Supabase (`iapqpsxodlhvhdfsftqi`).
 *
 * - Strictly server-enforced via `get_user_entitlement(auth.uid())`:
 *   - 'explorer' / signed-out callers receive anonymized Region (Mkoa) counts ONLY
 *     (`district_breakdown: []`, zero counterparty names, zero GPS coordinates, zero Wilaya).
 *   - Active 'operator_pro' / 'institutional' / admin callers receive full District (Wilaya)
 *     activity breakdown and export flag (`Exports: Yes`).
 */
export async function fetchNetworkSupplyIntelligence(): Promise<{
  data: NetworkSupplyIntelligencePayload
  error: string | null
}> {
  if (!isSupabaseConfigured()) {
    return { data: EMPTY_PAYLOAD, error: null }
  }
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { data: EMPTY_PAYLOAD, error: null }
  }

  const { data, error } = await supabase.rpc('get_network_supply_intelligence')
  if (error || !data || typeof data !== 'object') {
    return {
      data: EMPTY_PAYLOAD,
      error: error?.message || 'Unable to load live network intelligence.',
    }
  }

  const raw = data as Record<string, unknown>
  const rawCounters =
    raw.counters && typeof raw.counters === 'object'
      ? (raw.counters as Record<string, unknown>)
      : {}
  const rawAccess =
    raw.access && typeof raw.access === 'object'
      ? (raw.access as Record<string, unknown>)
      : {}

  const regionalSummary = Array.isArray(raw.regional_summary)
    ? raw.regional_summary
        .map(normalizeRegionalRow)
        .filter((x): x is RegionalActivityRow => x !== null)
    : []

  const districtUnlocked = Boolean(rawAccess.district_unlocked)
  const districtBreakdown =
    districtUnlocked && Array.isArray(raw.district_breakdown)
      ? raw.district_breakdown
          .map(normalizeDistrictRow)
          .filter((x): x is DistrictActivityRow => x !== null)
      : []

  return {
    data: {
      counters: {
        verified_counterparties: Math.max(
          0,
          Number(rawCounters.verified_counterparties ?? 0),
        ),
        active_opportunities: Math.max(
          0,
          Number(rawCounters.active_opportunities ?? 0),
        ),
        active_services: Math.max(0, Number(rawCounters.active_services ?? 0)),
        regions_covered: Math.max(
          0,
          Number(rawCounters.regions_covered ?? regionalSummary.length),
        ),
      },
      access: {
        district_unlocked: districtUnlocked,
        can_export: Boolean(rawAccess.can_export),
      },
      regional_summary: regionalSummary,
      district_breakdown: districtBreakdown,
      generated_at:
        typeof raw.generated_at === 'string'
          ? raw.generated_at
          : new Date().toISOString(),
    },
    error: null,
  }
}

function escapeCsvCell(value: string | number): string {
  const str = String(value)
  const neutralized = /^[=+\-@\t\r]/.test(str) ? `'${str}` : str
  if (/[",\n\r]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`
  }
  return neutralized
}

/**
 * Factual demand signal: true when active opportunity & reverse tender demand
 * strictly exceeds local verified service provider supply in the district.
 */
export function isDistrictHighDemand(row: DistrictActivityRow): boolean {
  return row.active_opportunities > row.verified_services
}

/**
 * Generates and downloads a clean CSV report of the District (Wilaya) Supply & Activity Breakdown.
 * Strictly callable only when `Exports: Yes` (`can_export === true`).
 */
export function exportDistrictIntelligenceCsv(
  rows: DistrictActivityRow[],
  regionFilter: string,
): void {
  if (typeof window === 'undefined' || rows.length === 0) return

  const headers = [
    'Region (Mkoa)',
    'District (Wilaya)',
    'Live Opportunities',
    'Asset / JV / Offtake',
    'Open Reverse Tenders',
    'Verified Service Providers',
    'Total Activity',
    'Demand Signal',
  ]

  const csvLines = [
    headers.map(escapeCsvCell).join(','),
    ...rows.map((row) =>
      [
        row.region,
        row.district,
        row.active_opportunities,
        row.asset_opportunities,
        row.procurement_tenders,
        row.verified_services,
        row.total_activity,
        isDistrictHighDemand(row) ? 'High Demand' : 'Balanced',
      ]
        .map(escapeCsvCell)
        .join(','),
    ),
  ]

  const blob = new Blob([csvLines.join('\r\n')], {
    type: 'text/csv;charset=utf-8;',
  })
  const url = URL.createObjectURL(blob)
  const dateStamp = new Date().toISOString().slice(0, 10)
  const suffix =
    regionFilter && regionFilter !== 'all'
      ? `-${regionFilter.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`
      : '-tanzania'

  const link = document.createElement('a')
  link.href = url
  link.setAttribute(
    'download',
    `mineconnect-district-supply-intelligence${suffix}-${dateStamp}.csv`,
  )
  document.body.appendChild(link)
  link.click()
  document.body.removeChild(link)
  URL.revokeObjectURL(url)
}
