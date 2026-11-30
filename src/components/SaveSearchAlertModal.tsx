'use client'

import { useEffect, useMemo, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  Bell,
  CheckCircle2,
  Lock,
  X,
} from 'lucide-react'
import {
  TANZANIA_REGION_DISTRICTS,
  TANZANIA_REGION_LIST,
} from '../data/tanzaniaDistricts'
import {
  OPPORTUNITY_COMMODITIES,
  OPPORTUNITY_FILTER_CATEGORIES,
} from '../lib/opportunityFilters'
import { SERVICE_FILTER_CATEGORIES } from '../lib/serviceCategories'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import {
  createSavedSearchAlert,
  fetchMySavedSearchAlerts,
} from '../lib/listingEngagement'
import type { SavedAlertDirectoryType } from '../types/database'

export interface SaveSearchAlertModalProps {
  open: boolean
  onClose: () => void
  directoryType: SavedAlertDirectoryType
  initialCommodity?: string
  initialCategory?: string
  initialRegion?: string
  initialDistrict?: string
  onSaved?: () => void
}

export default function SaveSearchAlertModal({
  open,
  onClose,
  directoryType,
  initialCommodity = 'ALL',
  initialCategory = 'ALL',
  initialRegion = 'ALL',
  initialDistrict = '',
  onSaved,
}: SaveSearchAlertModalProps) {
  const { session, isAdmin } = useAuthState()
  const { subscriptionTier, isPaidActive } = useSubscription()

  const canUseInstantAlerts =
    isAdmin ||
    (isPaidActive &&
      (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional'))

  const [label, setLabel] = useState('')
  const [commodity, setCommodity] = useState(initialCommodity || 'ALL')
  const [category, setCategory] = useState(initialCategory || 'ALL')
  const [region, setRegion] = useState(initialRegion || 'ALL')
  const [district, setDistrict] = useState(initialDistrict || '')
  const [instantEnabled, setInstantEnabled] = useState(canUseInstantAlerts)
  const [existingCount, setExistingCount] = useState(0)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [savedMsg, setSavedMsg] = useState<string | null>(null)

  useEffect(() => {
    if (!open) return
    setCommodity(initialCommodity || 'ALL')
    setCategory(initialCategory || 'ALL')
    setRegion(initialRegion || 'ALL')
    setDistrict(initialDistrict || '')
    setInstantEnabled(canUseInstantAlerts)
    setLabel('')
    setError(null)
    setSavedMsg(null)

    if (session) {
      void fetchMySavedSearchAlerts().then((rows) => {
        setExistingCount(rows.length)
      })
    }
  }, [
    open,
    initialCommodity,
    initialCategory,
    initialRegion,
    initialDistrict,
    canUseInstantAlerts,
    session,
  ])

  useEffect(() => {
    if (!open) return
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [open, onClose])

  const availableDistricts = useMemo(() => {
    if (!region || region === 'ALL' || region === 'NATIONWIDE') return []
    return TANZANIA_REGION_DISTRICTS[region] ?? []
  }, [region])

  if (!open) return null

  const explorerQuotaReached = !canUseInstantAlerts && existingCount >= 1

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault()
    setError(null)
    setSavedMsg(null)

    if (explorerQuotaReached) {
      setError(
        'Explorer accounts include 1 saved watchlist preview. Upgrade to Operator Pro or Institutional / JV Desk for unlimited alerts and instant notifications.',
      )
      return
    }

    setSaving(true)
    try {
      const res = await createSavedSearchAlert({
        directoryType,
        label: label.trim() || null,
        commodity: directoryType === 'opportunities' ? commodity : null,
        category,
        region,
        district: district || null,
        instantAlertsEnabled: canUseInstantAlerts ? instantEnabled : false,
      })
      if (res.error) {
        setError(res.error)
        return
      }
      setSavedMsg(
        canUseInstantAlerts && instantEnabled
          ? 'Instant alert rule saved. Manage alerts anytime from your Dashboard.'
          : 'Watchlist alert saved. Manage alerts anytime from your Dashboard.',
      )
      setExistingCount((c) => c + 1)
      onSaved?.()
    } finally {
      setSaving(false)
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Save Commodity and Region Search Alert"
      className="fixed inset-0 z-[75] flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <div
        className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs animate-fade"
        onClick={onClose}
      />

      <div className="relative z-10 w-full max-w-xl overflow-hidden rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] shadow-2xl animate-rise sm:rounded-2xl">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E6DFD3] bg-[#F3EFE6] px-5 py-4 sm:px-6">
          <div className="flex items-start gap-3">
            <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#B85D19]">
              <Bell size={17} />
            </span>
            <div>
              <h2 className="font-display text-xl font-medium text-[#1C1917]">
                Save {directoryType === 'opportunities' ? 'Opportunity' : 'Service'} Alert
              </h2>
              <p className="mt-0.5 text-xs text-[#57534E]">
                Track new verified listings matched to your commodity, category, region, and
                district criteria.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close save alert dialog"
            className="flex min-h-[38px] min-w-[38px] items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6">
          {!session ? (
            <div className="space-y-4">
              <p className="text-sm leading-relaxed text-[#3F3F46]">
                Sign in to save regional and commodity watchlists. Active{' '}
                <strong className="text-[#1C1917]">Operator Pro</strong> and{' '}
                <strong className="text-[#1C1917]">Institutional / JV Desk</strong> subscribers
                receive unlimited alert rules with instant notifications.
              </p>
              <div className="flex flex-wrap gap-2.5">
                <Link
                  to="/login"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2.5 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>Sign In to Save Alert</span>
                  <ArrowRight size={14} />
                </Link>
                <Link
                  to="/pricing"
                  onClick={onClose}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-[#1C1917] bg-white px-4 py-2.5 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                >
                  <span>Compare Plans</span>
                </Link>
              </div>
            </div>
          ) : (
            <form onSubmit={handleSave} className="space-y-4">
              {savedMsg && (
                <div
                  role="status"
                  className="flex items-start gap-2 rounded-xl border border-[#B7D7C4] bg-[#E7F3EC] p-3 text-xs text-[#14532D]"
                >
                  <CheckCircle2 size={15} className="mt-0.5 shrink-0" />
                  <div>
                    <p className="font-semibold">{savedMsg}</p>
                    <Link
                      to="/dashboard"
                      onClick={onClose}
                      className="mt-1 inline-block font-semibold underline"
                    >
                      View Saved Alerts in Dashboard →
                    </Link>
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="flex items-start gap-2 rounded-xl border border-[#E5B4B4] bg-[#FEE2E2] p-3 text-xs text-[#7F1D1D]"
                >
                  <AlertCircle size={15} className="mt-0.5 shrink-0" />
                  <span>{error}</span>
                </div>
              )}

              <div>
                <label
                  htmlFor="alert-label-input"
                  className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                >
                  Alert Label (Optional)
                </label>
                <input
                  id="alert-label-input"
                  type="text"
                  maxLength={120}
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder={
                    directoryType === 'opportunities'
                      ? 'e.g. Geita Gold JVs & PML Opportunities'
                      : 'e.g. Lake Zone Drilling & Assay Providers'
                  }
                  className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3.5 py-2 text-sm text-[#1C1917] placeholder-[#8C857B] focus:border-[#B85D19] focus:outline-none focus:ring-2 focus:ring-[#B85D19]/20"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {directoryType === 'opportunities' && (
                  <div>
                    <label
                      htmlFor="alert-commodity-select"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      Commodity
                    </label>
                    <select
                      id="alert-commodity-select"
                      value={commodity}
                      onChange={(e) => setCommodity(e.target.value)}
                      className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                    >
                      <option value="ALL">All Commodities</option>
                      {OPPORTUNITY_COMMODITIES.map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div className={directoryType === 'services' ? 'sm:col-span-2' : ''}>
                  <label
                    htmlFor="alert-category-select"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Category
                  </label>
                  <select
                    id="alert-category-select"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                  >
                    <option value="ALL">
                      {directoryType === 'opportunities' ? 'All Categories' : 'All Services'}
                    </option>
                    {(directoryType === 'opportunities'
                      ? OPPORTUNITY_FILTER_CATEGORIES
                      : SERVICE_FILTER_CATEGORIES
                    ).map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="alert-region-select"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Region (Mkoa)
                  </label>
                  <select
                    id="alert-region-select"
                    value={region}
                    onChange={(e) => {
                      setRegion(e.target.value)
                      setDistrict('')
                    }}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none"
                  >
                    <option value="ALL">All Tanzania Regions</option>
                    {directoryType === 'services' && (
                      <option value="NATIONWIDE">Nationwide</option>
                    )}
                    {TANZANIA_REGION_LIST.map((r) => (
                      <option key={r} value={r}>
                        {r}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label
                    htmlFor="alert-district-select"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    District (Wilaya)
                  </label>
                  <select
                    id="alert-district-select"
                    value={district}
                    disabled={availableDistricts.length === 0}
                    onChange={(e) => setDistrict(e.target.value)}
                    className="mt-1 min-h-[42px] w-full rounded-xl border border-[#DDD4C4] bg-white px-3 py-2 text-sm text-[#1C1917] focus:border-[#B85D19] focus:outline-none disabled:cursor-not-allowed disabled:bg-[#F3EFE6] disabled:text-[#8C857B]"
                  >
                    <option value="">
                      {availableDistricts.length > 0
                        ? `All Districts (${region})`
                        : 'Select region first'}
                    </option>
                    {availableDistricts.map((d) => (
                      <option key={d} value={d}>
                        {d}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              {/* Instant Alert Entitlement Toggle */}
              {canUseInstantAlerts ? (
                <label className="flex cursor-pointer items-start justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-white p-3.5 transition hover:border-[#B85D19]/50">
                  <div>
                    <span className="text-sm font-semibold text-[#1C1917]">
                      Enable Instant Listing Alerts
                    </span>
                    <p className="mt-0.5 text-xs text-[#57534E]">
                      Active on your paid plan — get notified as soon as matching verified
                      counterparties publish.
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={instantEnabled}
                    onChange={(e) => setInstantEnabled(e.target.checked)}
                    className="mt-1 h-5 w-5 accent-[#B85D19]"
                  />
                </label>
              ) : (
                <div className="rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-3.5">
                  <div className="flex items-start gap-2.5">
                    <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                    <div className="min-w-0 flex-1 text-xs leading-relaxed text-[#3F3F46]">
                      <p className="font-semibold text-[#1C1917]">
                        Explorer Watchlist Preview ({Math.min(existingCount, 1)} / 1 used)
                      </p>
                      <p className="mt-0.5">
                        Explorer accounts include 1 saved watchlist preview (instant alerts
                        paused). Upgrade to{' '}
                        <strong className="text-[#1C1917]">Operator Pro</strong> or{' '}
                        <strong className="text-[#1C1917]">Institutional / JV Desk</strong> for
                        unlimited saved rules and instant alert delivery.
                      </p>
                      <Link
                        to="/pricing"
                        search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                        onClick={onClose}
                        className="mt-2 inline-flex items-center gap-1 font-semibold text-[#B85D19] hover:underline"
                      >
                        <span>Upgrade for Instant Alerts</span>
                        <ArrowRight size={12} />
                      </Link>
                    </div>
                  </div>
                </div>
              )}

              <div className="flex flex-wrap items-center justify-end gap-2 border-t border-[#E6DFD3] pt-4">
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[42px] rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving || explorerQuotaReached}
                  className="inline-flex min-h-[42px] items-center gap-2 rounded-xl bg-[#B85D19] px-5 py-2 text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
                >
                  <Bell size={14} />
                  <span>{saving ? 'Saving...' : 'Save Alert'}</span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  )
}
