'use client'

import { memo, useCallback, useEffect, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  AlertCircle,
  ArrowRight,
  Bell,
  BellOff,
  CheckCircle2,
  Inbox,
  Lock,
  Plus,
  Send,
  Trash2,
} from 'lucide-react'
import {
  ENGAGEMENT_UPDATED_EVENT,
  deleteSavedSearchAlert,
  fetchMyListingInquiries,
  fetchMySavedSearchAlerts,
  toggleSavedSearchAlertInstant,
  updateListingInquiryStatus,
} from '../lib/listingEngagement'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import type {
  ListingInquiryRecord,
  ListingInquiryStatus,
  SavedSearchAlertRecord,
} from '../types/database'
import SaveSearchAlertModal from './SaveSearchAlertModal'

type EngagementTab = 'inquiries' | 'alerts'

const INQUIRY_STATUSES: readonly ListingInquiryStatus[] = [
  'New',
  'Responded',
  'Archived',
]

function statusPillClasses(status: ListingInquiryStatus): string {
  switch (status) {
    case 'Responded':
      return 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
    case 'Archived':
      return 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
    default:
      return 'border-[#E6C57A] bg-[#FEF3C7] text-[#78350F]'
  }
}

const DashboardEngagementTabs = memo(function DashboardEngagementTabs() {
  const { session, isAdmin } = useAuthState()
  const { subscriptionTier, isPaidActive } = useSubscription()

  const userId = session?.user.id ?? null
  const canUseInstantAlerts =
    isAdmin ||
    (isPaidActive &&
      (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional'))

  const [activeTab, setActiveTab] = useState<EngagementTab>('inquiries')
  const [incomingInquiries, setIncomingInquiries] = useState<ListingInquiryRecord[]>([])
  const [sentInquiries, setSentInquiries] = useState<ListingInquiryRecord[]>([])
  const [alerts, setAlerts] = useState<SavedSearchAlertRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  )
  const [createAlertOpen, setCreateAlertOpen] = useState(false)
  const [createAlertDir, setCreateAlertDir] = useState<'opportunities' | 'services'>(
    'opportunities',
  )

  const loadEngagement = useCallback(async () => {
    if (!userId) return
    try {
      const [inquiriesRes, alertsRes] = await Promise.all([
        fetchMyListingInquiries(),
        fetchMySavedSearchAlerts(),
      ])
      setIncomingInquiries(inquiriesRes.incoming)
      setSentInquiries(inquiriesRes.sent)
      setAlerts(alertsRes)
    } finally {
      setLoading(false)
    }
  }, [userId])

  useEffect(() => {
    void loadEngagement()
  }, [loadEngagement])

  useEffect(() => {
    const onUpdated = () => {
      void loadEngagement()
    }
    window.addEventListener(ENGAGEMENT_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(ENGAGEMENT_UPDATED_EVENT, onUpdated)
    }
  }, [loadEngagement])

  const handleStatusChange = async (
    inquiryId: string,
    nextStatus: ListingInquiryStatus,
  ) => {
    setFeedback(null)
    setUpdatingId(inquiryId)
    try {
      const res = await updateListingInquiryStatus(inquiryId, nextStatus)
      if (res.error) {
        setFeedback({ type: 'err', text: res.error })
        return
      }
      setIncomingInquiries((prev) =>
        prev.map((item) =>
          item.id === inquiryId ? { ...item, status: nextStatus } : item,
        ),
      )
      setFeedback({ type: 'ok', text: `Inquiry status updated to "${nextStatus}".` })
    } finally {
      setUpdatingId(null)
    }
  }

  const handleToggleAlert = async (alert: SavedSearchAlertRecord) => {
    setFeedback(null)
    if (!canUseInstantAlerts && !alert.instant_alerts_enabled) {
      setFeedback({
        type: 'err',
        text: 'Instant alerts require an active Operator Pro or Institutional / JV Desk subscription.',
      })
      return
    }
    setUpdatingId(alert.id)
    try {
      const res = await toggleSavedSearchAlertInstant(
        alert.id,
        !alert.instant_alerts_enabled,
      )
      if (res.error) {
        setFeedback({ type: 'err', text: res.error })
        return
      }
      setAlerts((prev) =>
        prev.map((a) =>
          a.id === alert.id
            ? { ...a, instant_alerts_enabled: !alert.instant_alerts_enabled }
            : a,
        ),
      )
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDeleteAlert = async (alertId: string) => {
    setFeedback(null)
    setUpdatingId(alertId)
    try {
      const res = await deleteSavedSearchAlert(alertId)
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error || 'Unable to delete alert.' })
        return
      }
      setAlerts((prev) => prev.filter((a) => a.id !== alertId))
      setFeedback({ type: 'ok', text: 'Saved alert removed.' })
    } finally {
      setUpdatingId(null)
    }
  }

  const newIncomingCount = incomingInquiries.filter((i) => i.status === 'New').length

  return (
    <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] shadow-2xs">
      {/* Tab Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD3] bg-[#F3EFE6] px-5 py-3.5 sm:px-6">
        <div
          role="tablist"
          aria-label="Counterparty RFQs and Saved Search Alerts"
          className="flex flex-wrap items-center gap-2"
        >
          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'inquiries'}
            onClick={() => {
              setActiveTab('inquiries')
              setFeedback(null)
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'inquiries'
                ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19]/60 hover:text-[#B85D19]'
            }`}
          >
            <Inbox size={14} />
            <span>Incoming RFQs &amp; Inquiries</span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                activeTab === 'inquiries'
                  ? 'bg-white/20 text-[#FAF8F5]'
                  : 'bg-[#F3EFE6] text-[#1C1917]'
              }`}
            >
              {incomingInquiries.length}
              {newIncomingCount > 0 ? ` · ${newIncomingCount} new` : ''}
            </span>
          </button>

          <button
            type="button"
            role="tab"
            aria-selected={activeTab === 'alerts'}
            onClick={() => {
              setActiveTab('alerts')
              setFeedback(null)
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'alerts'
                ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19]/60 hover:text-[#B85D19]'
            }`}
          >
            <Bell size={14} />
            <span>Saved Alerts</span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                activeTab === 'alerts'
                  ? 'bg-white/20 text-[#FAF8F5]'
                  : 'bg-[#F3EFE6] text-[#1C1917]'
              }`}
            >
              {alerts.length}
            </span>
          </button>
        </div>

        {activeTab === 'alerts' && (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setCreateAlertDir('opportunities')
                setCreateAlertOpen(true)
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#B85D19]/45 bg-white px-3 py-1.5 text-xs font-semibold text-[#B85D19] transition hover:bg-[#B85D19] hover:text-[#FAF8F5]"
            >
              <Plus size={13} />
              <span>Opportunity Alert</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setCreateAlertDir('services')
                setCreateAlertOpen(true)
              }}
              className="inline-flex min-h-[36px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-white px-3 py-1.5 text-xs font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19]"
            >
              <Plus size={13} />
              <span>Service Alert</span>
            </button>
          </div>
        )}
      </div>

      {/* Tab Panel Body */}
      <div className="p-5 sm:p-6">
        {feedback && (
          <div
            role={feedback.type === 'err' ? 'alert' : 'status'}
            className={`mb-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs ${
              feedback.type === 'err'
                ? 'border-[#E5B4B4] bg-[#FEE2E2] text-[#7F1D1D]'
                : 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
            }`}
          >
            {feedback.type === 'err' ? (
              <AlertCircle size={14} className="mt-0.5 shrink-0" />
            ) : (
              <CheckCircle2 size={14} className="mt-0.5 shrink-0" />
            )}
            <span>{feedback.text}</span>
          </div>
        )}

        {loading ? (
          <p className="py-6 text-sm text-[#57534E]">
            Loading counterparty inquiries and saved alerts...
          </p>
        ) : activeTab === 'inquiries' ? (
          <div className="space-y-6">
            {/* Incoming Inquiries for Listing Owners */}
            <div>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="font-display text-lg font-medium text-[#1C1917]">
                  Incoming Inquiries on Your Listings ({incomingInquiries.length})
                </h3>
                <span className="font-mono text-[10.5px] uppercase tracking-wider text-[#57534E]">
                  Update status as you respond
                </span>
              </div>

              {incomingInquiries.length === 0 ? (
                <div className="mt-3 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-7 text-center">
                  <p className="text-sm font-medium text-[#1C1917]">
                    No incoming RFQs or Expressions of Interest yet.
                  </p>
                  <p className="mt-1 text-xs text-[#57534E]">
                    When active Operator Pro or Institutional / JV Desk counterparties inquire
                    about your published opportunities or services, they appear here.
                  </p>
                </div>
              ) : (
                <div className="mt-3 space-y-3">
                  {incomingInquiries.map((inq) => (
                    <article
                      key={inq.id}
                      className="rounded-xl border border-[#E6DFD3] bg-white p-4"
                    >
                      <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span
                              className={`inline-flex items-center rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider ${statusPillClasses(inq.status)}`}
                            >
                              {inq.status}
                            </span>
                            <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                              {inq.inquiry_type}
                            </span>
                            <span className="font-mono text-[10.5px] uppercase text-[#B85D19]">
                              {inq.listing_type}
                            </span>
                            <span className="font-mono text-[10.5px] text-[#57534E] tabular-nums">
                              {new Date(inq.created_at).toLocaleDateString()}
                            </span>
                          </div>

                          <h4 className="mt-2 font-display text-lg font-medium text-[#1C1917]">
                            {inq.subject}
                          </h4>
                          {inq.listing_title && (
                            <p className="mt-0.5 text-xs font-medium text-[#57534E]">
                              Listing: <span className="text-[#1C1917]">{inq.listing_title}</span>
                            </p>
                          )}
                          <p className="mt-2 whitespace-pre-line text-sm leading-relaxed text-[#3F3F46]">
                            {inq.message}
                          </p>
                          <p className="mt-2.5 font-mono text-[11px] text-[#57534E]">
                            From:{' '}
                            <strong className="text-[#1C1917]">
                              {inq.requester_name || 'Verified Member'}
                            </strong>
                            {inq.requester_email ? (
                              <>
                                {' · '}
                                <a
                                  href={`mailto:${inq.requester_email}?subject=${encodeURIComponent(`Re: ${inq.subject}`)}`}
                                  className="text-[#B85D19] hover:underline"
                                >
                                  {inq.requester_email}
                                </a>
                              </>
                            ) : null}
                          </p>
                        </div>

                        {/* Owner Status Controls */}
                        <div className="flex shrink-0 flex-wrap items-center gap-1.5 sm:flex-col sm:items-end">
                          <span className="font-mono text-[9.5px] uppercase tracking-wider text-[#57534E]">
                            Status
                          </span>
                          <div className="flex flex-wrap gap-1.5">
                            {INQUIRY_STATUSES.map((st) => {
                              const active = inq.status === st
                              return (
                                <button
                                  key={st}
                                  type="button"
                                  disabled={updatingId === inq.id || active}
                                  onClick={() => void handleStatusChange(inq.id, st)}
                                  className={`min-h-[34px] rounded-lg border px-2.5 py-1 font-mono text-[10.5px] font-semibold transition ${
                                    active
                                      ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                                      : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
                                  }`}
                                >
                                  {st}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    </article>
                  ))}
                </div>
              )}
            </div>

            {/* Sent Inquiries Tracker */}
            {sentInquiries.length > 0 && (
              <div className="border-t border-[#E6DFD3] pt-5">
                <div className="flex items-center gap-2">
                  <Send size={14} className="text-[#B85D19]" />
                  <h3 className="font-display text-lg font-medium text-[#1C1917]">
                    Your Sent RFQs &amp; Expressions of Interest ({sentInquiries.length})
                  </h3>
                </div>
                <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
                  {sentInquiries.map((inq) => (
                    <article
                      key={inq.id}
                      className="rounded-xl border border-[#E6DFD3] bg-[#F3EFE6]/60 p-4"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-[#DDD4C4] bg-white px-2.5 py-0.5 font-mono text-[10px] font-semibold text-[#1C1917]">
                          {inq.inquiry_type}
                        </span>
                        <span
                          className={`rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${statusPillClasses(inq.status)}`}
                        >
                          {inq.status}
                        </span>
                      </div>
                      <h4 className="mt-2 font-display text-base font-medium text-[#1C1917]">
                        {inq.subject}
                      </h4>
                      {inq.listing_title && (
                        <p className="mt-0.5 truncate text-xs text-[#57534E]">
                          {inq.listing_title}
                        </p>
                      )}
                      <p className="mt-1.5 line-clamp-2 text-xs leading-relaxed text-[#3F3F46]">
                        {inq.message}
                      </p>
                      <p className="mt-2 font-mono text-[10px] text-[#57534E] tabular-nums">
                        Sent {new Date(inq.created_at).toLocaleDateString()}
                      </p>
                    </article>
                  ))}
                </div>
              </div>
            )}
          </div>
        ) : (
          /* Saved Alerts Tab */
          <div className="space-y-4">
            {!canUseInstantAlerts && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <p className="text-xs leading-relaxed text-[#3F3F46]">
                    <strong className="text-[#1C1917]">Explorer Watchlist Preview:</strong>{' '}
                    Save 1 regional/commodity watchlist preview. Upgrade to{' '}
                    <strong className="text-[#1C1917]">Operator Pro</strong> or{' '}
                    <strong className="text-[#1C1917]">Institutional / JV Desk</strong> for
                    unlimited alert rules and instant notifications.
                  </p>
                </div>
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  className="inline-flex min-h-[38px] shrink-0 items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>Upgrade Plan</span>
                  <ArrowRight size={13} />
                </Link>
              </div>
            )}

            {alerts.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-8 text-center">
                <p className="text-sm font-medium text-[#1C1917]">
                  No saved commodity or region alerts yet.
                </p>
                <p className="mt-1 text-xs text-[#57534E]">
                  Use &ldquo;Save Alert&rdquo; on the Opportunities or Services directory filter
                  bar—or create one above—to monitor specific Tanzanian regions, districts, and
                  minerals.
                </p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {alerts.map((alert) => (
                  <article
                    key={alert.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E6DFD3] bg-white p-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                          {alert.directory_type === 'opportunities'
                            ? 'Opportunities'
                            : 'Services'}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            alert.instant_alerts_enabled
                              ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                              : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                          }`}
                        >
                          {alert.instant_alerts_enabled ? (
                            <>
                              <Bell size={10} /> Instant On
                            </>
                          ) : (
                            <>
                              <BellOff size={10} /> Watchlist Preview
                            </>
                          )}
                        </span>
                      </div>

                      <h4 className="mt-2.5 font-display text-lg font-medium text-[#1C1917]">
                        {alert.label || 'Saved Regional Watchlist'}
                      </h4>

                      <div className="mt-2 flex flex-wrap gap-1.5 text-xs">
                        {alert.commodity && (
                          <span className="rounded-md border border-[#E6DFD3] bg-[#FAF8F5] px-2 py-0.5 text-[#3F3F46]">
                            Commodity: <strong className="text-[#1C1917]">{alert.commodity}</strong>
                          </span>
                        )}
                        {alert.category && (
                          <span className="rounded-md border border-[#E6DFD3] bg-[#FAF8F5] px-2 py-0.5 text-[#3F3F46]">
                            Category: <strong className="text-[#1C1917]">{alert.category}</strong>
                          </span>
                        )}
                        {alert.region && (
                          <span className="rounded-md border border-[#E6DFD3] bg-[#FAF8F5] px-2 py-0.5 text-[#3F3F46]">
                            Region: <strong className="text-[#1C1917]">{alert.region}</strong>
                            {alert.district ? ` · ${alert.district}` : ''}
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE0] pt-3">
                      {alert.directory_type === 'opportunities' ? (
                        <Link
                          to="/opportunities"
                          search={{
                            mineral: alert.commodity ?? undefined,
                            type: alert.category ?? undefined,
                            region: alert.region && alert.region !== 'Nationwide' ? alert.region : undefined,
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#B85D19] hover:underline"
                        >
                          <span>Open Directory</span>
                          <ArrowRight size={12} />
                        </Link>
                      ) : (
                        <Link
                          to="/services"
                          search={{
                            category: alert.category ?? undefined,
                          }}
                          className="inline-flex items-center gap-1 text-xs font-semibold text-[#B85D19] hover:underline"
                        >
                          <span>Open Directory</span>
                          <ArrowRight size={12} />
                        </Link>
                      )}

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={updatingId === alert.id}
                          onClick={() => void handleToggleAlert(alert)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                        >
                          {alert.instant_alerts_enabled
                            ? 'Pause Instant'
                            : canUseInstantAlerts
                              ? 'Enable Instant'
                              : 'Unlock Instant'}
                        </button>
                        <button
                          type="button"
                          disabled={updatingId === alert.id}
                          onClick={() => void handleDeleteAlert(alert.id)}
                          aria-label="Delete saved alert"
                          className="inline-flex min-h-[34px] items-center justify-center rounded-lg border border-[#E5B4B4] bg-[#FEE2E2]/60 px-2 py-1 text-[#7F1D1D] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                        >
                          <Trash2 size={13} />
                        </button>
                      </div>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      <SaveSearchAlertModal
        open={createAlertOpen}
        onClose={() => setCreateAlertOpen(false)}
        directoryType={createAlertDir}
        onSaved={() => void loadEngagement()}
      />
    </section>
  )
})

export default DashboardEngagementTabs
