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
  Send,
  UserCheck,
  UserMinus,
} from 'lucide-react'
import {
  ENGAGEMENT_UPDATED_EVENT,
  fetchMyListingInquiries,
  updateListingInquiryStatus,
} from '../lib/listingEngagement'
import {
  FOLLOWS_UPDATED_EVENT,
  fetchMyUserNotifications,
  markUserNotificationRead,
  toggleCounterpartyAlerts,
  unfollowCounterparty,
  useFollowedCounterparties,
} from '../lib/counterpartyFollows'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'
import type {
  FollowedCounterpartyRecord,
  ListingInquiryRecord,
  ListingInquiryStatus,
  UserNotificationRecord,
} from '../types/database'
import { VerifiedCounterpartyBadge } from './VerificationBadge'

type EngagementTab = 'inquiries' | 'followed'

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

function formatCounterpartyKindLabel(kind?: string | null): string {
  switch ((kind || '').toLowerCase()) {
    case 'opportunity_issuer':
      return 'Mine Operator / Opportunity Issuer'
    case 'service_provider':
      return 'Technical Service Provider'
    case 'individual':
      return 'Individual / Specialist'
    default:
      return 'Verified Counterparty'
  }
}

const DashboardEngagementTabs = memo(function DashboardEngagementTabs() {
  const { session, isAdmin } = useAuthState()
  const { subscriptionTier, isPaidActive } = useSubscription()
  const {
    follows,
    loading: loadingFollows,
    refresh: refreshFollows,
  } = useFollowedCounterparties()

  const userId = session?.user.id ?? null
  const canUseInstantAlerts =
    isAdmin ||
    (isPaidActive &&
      (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional'))

  const [activeTab, setActiveTab] = useState<EngagementTab>('inquiries')
  const [incomingInquiries, setIncomingInquiries] = useState<ListingInquiryRecord[]>([])
  const [sentInquiries, setSentInquiries] = useState<ListingInquiryRecord[]>([])
  const [notifications, setNotifications] = useState<UserNotificationRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [updatingId, setUpdatingId] = useState<string | null>(null)
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  )

  const loadEngagement = useCallback(async () => {
    if (!userId) return
    try {
      const [inquiriesRes, notifRows] = await Promise.all([
        fetchMyListingInquiries(),
        fetchMyUserNotifications(),
      ])
      setIncomingInquiries(inquiriesRes.incoming)
      setSentInquiries(inquiriesRes.sent)
      setNotifications(notifRows)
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
    window.addEventListener(FOLLOWS_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(ENGAGEMENT_UPDATED_EVENT, onUpdated)
      window.removeEventListener(FOLLOWS_UPDATED_EVENT, onUpdated)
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

  const handleToggleFollowAlert = async (follow: FollowedCounterpartyRecord) => {
    setFeedback(null)
    if (!canUseInstantAlerts && !follow.instant_alerts_enabled) {
      setFeedback({
        type: 'err',
        text: 'Instant workspace alerts require an active Operator Pro or Institutional / JV Desk subscription.',
      })
      return
    }
    setUpdatingId(follow.id)
    try {
      const res = await toggleCounterpartyAlerts(
        follow.id,
        !follow.instant_alerts_enabled,
      )
      if (res.error) {
        setFeedback({ type: 'err', text: res.error })
        return
      }
      await refreshFollows(true)
      setFeedback({
        type: 'ok',
        text: !follow.instant_alerts_enabled
          ? `Instant workspace alerts enabled for ${follow.counterparty_name}.`
          : `Alerts paused for ${follow.counterparty_name}.`,
      })
    } finally {
      setUpdatingId(null)
    }
  }

  const handleUnfollow = async (follow: FollowedCounterpartyRecord) => {
    setFeedback(null)
    setUpdatingId(follow.id)
    try {
      const res = await unfollowCounterparty(follow.counterparty_id)
      if (!res.ok) {
        setFeedback({ type: 'err', text: res.error || 'Unable to unfollow profile.' })
        return
      }
      await refreshFollows(true)
      setFeedback({ type: 'ok', text: `Unfollowed ${follow.counterparty_name}.` })
    } finally {
      setUpdatingId(null)
    }
  }

  const handleMarkNotificationRead = async (notificationId: string) => {
    setUpdatingId(notificationId)
    try {
      const res = await markUserNotificationRead(notificationId)
      if (res.ok) {
        setNotifications((prev) =>
          prev.map((n) => (n.id === notificationId ? { ...n, is_read: true } : n)),
        )
      }
    } finally {
      setUpdatingId(null)
    }
  }

  const newIncomingCount = incomingInquiries.filter((i) => i.status === 'New').length
  const unreadNotifications = notifications.filter((n) => !n.is_read)

  return (
    <section className="rounded-2xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] shadow-2xs">
      {/* Unread Workspace Alerts Banner (Always accessible when paid user has unread alerts) */}
      {unreadNotifications.length > 0 && (
        <div className="border-b border-[#E6DFD3] bg-[#F3EFE6] px-5 py-4 sm:px-6">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Bell size={15} className="text-[#B85D19]" />
              <span className="font-mono text-[11px] font-semibold uppercase tracking-wider text-[#1C1917]">
                Workspace Alerts · {unreadNotifications.length} Unread
              </span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('followed')}
              className="text-xs font-semibold text-[#B85D19] hover:underline"
            >
              Manage Followed Counterparties →
            </button>
          </div>
          <ul className="mt-3 space-y-2">
            {unreadNotifications.slice(0, 4).map((notif) => (
              <li
                key={notif.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-4 py-2.5 text-xs"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="h-2 w-2 shrink-0 rounded-full bg-[#B85D19]" aria-hidden="true" />
                    <span className="font-mono text-[10px] font-semibold uppercase tracking-wider text-[#B85D19]">
                      New {notif.listing_type}
                    </span>
                    <span className="font-semibold text-[#1C1917]">
                      {notif.counterparty_name || 'Verified Counterparty'}
                    </span>
                    <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                      {new Date(notif.created_at).toLocaleDateString()}
                    </span>
                  </div>
                  <p className="mt-0.5 truncate text-sm font-medium text-[#1C1917]">
                    {notif.title}
                  </p>
                </div>
                <div className="flex shrink-0 items-center gap-2">
                  <Link
                    to={notif.listing_type === 'service' ? '/services' : '/opportunities'}
                    search={
                      notif.listing_type === 'opportunity'
                        ? { q: notif.title }
                        : undefined
                    }
                    className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#B85D19] px-3 py-1 text-[11px] font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                  >
                    <span>View {notif.listing_type === 'service' ? 'Service' : 'Opportunity'}</span>
                    <ArrowRight size={12} />
                  </Link>
                  <button
                    type="button"
                    disabled={updatingId === notif.id}
                    onClick={() => void handleMarkNotificationRead(notif.id)}
                    className="inline-flex min-h-[34px] items-center rounded-lg border border-[#DDD4C4] bg-white px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                  >
                    Mark as read
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Unified 2-Tab Navigation Header */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E6DFD3] bg-[#F3EFE6]/70 px-5 py-3.5 sm:px-6">
        <div
          role="tablist"
          aria-label="Counterparty RFQs and Followed Counterparties"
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
            aria-selected={activeTab === 'followed'}
            onClick={() => {
              setActiveTab('followed')
              setFeedback(null)
            }}
            className={`inline-flex min-h-[40px] items-center gap-2 rounded-xl border px-4 py-2 text-xs font-semibold transition ${
              activeTab === 'followed'
                ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5]'
                : 'border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19]/60 hover:text-[#B85D19]'
            }`}
          >
            <UserCheck size={14} />
            <span>Followed Counterparties</span>
            <span
              className={`rounded-full px-2 py-0.5 font-mono text-[10px] tabular-nums ${
                activeTab === 'followed'
                  ? 'bg-white/20 text-[#FAF8F5]'
                  : 'bg-[#F3EFE6] text-[#1C1917]'
              }`}
            >
              {follows.length}
              {unreadNotifications.length > 0
                ? ` · ${unreadNotifications.length} unread`
                : ''}
            </span>
          </button>
        </div>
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

        {loading && loadingFollows ? (
          <p className="py-6 text-sm text-[#57534E]">
            Loading counterparty inquiries and followed profiles...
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
          /* Unified Followed Counterparties & Workspace Alerts Tab */
          <div className="space-y-6">
            {!canUseInstantAlerts && (
              <div className="flex flex-col justify-between gap-3 rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] p-4 sm:flex-row sm:items-center">
                <div className="flex items-start gap-2.5">
                  <Lock size={15} className="mt-0.5 shrink-0 text-[#B85D19]" />
                  <p className="text-xs leading-relaxed text-[#3F3F46]">
                    <strong className="text-[#1C1917]">
                      Explorer Watchlist Preview ({Math.min(follows.length, 1)} / 1):
                    </strong>{' '}
                    Bookmark 1 Verified Counterparty profile without instant alerts. Upgrade to{' '}
                    <strong className="text-[#1C1917]">Operator Pro</strong> or{' '}
                    <strong className="text-[#1C1917]">Institutional / JV Desk</strong> for
                    unlimited follows and automatic workspace notifications whenever a followed
                    verified profile publishes.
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

            {/* Followed Verified Counterparty Profiles Grid */}
            {follows.length === 0 ? (
              <div className="rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 px-5 py-8 text-center">
                <p className="text-sm font-medium text-[#1C1917]">
                  You are not following any Verified Counterparty profiles yet.
                </p>
                <p className="mt-1 text-xs text-[#57534E]">
                  Click <strong className="text-[#1C1917]">Follow Profile</strong> on any
                  Opportunity card, Service card, Map inspector, or Listing Detail Modal to
                  receive workspace alerts when that verified profile publishes.
                </p>
                <div className="mt-4 flex flex-wrap justify-center gap-2.5">
                  <Link
                    to="/opportunities"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                  >
                    <span>Browse Opportunities</span>
                    <ArrowRight size={13} />
                  </Link>
                  <Link
                    to="/services"
                    className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#1C1917] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:bg-[#1C1917] hover:text-[#FAF8F5]"
                  >
                    <span>Browse Services</span>
                  </Link>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
                {follows.map((follow) => (
                  <article
                    key={follow.id}
                    className="flex flex-col justify-between rounded-xl border border-[#E6DFD3] bg-white p-4"
                  >
                    <div>
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <VerifiedCounterpartyBadge size="xs" />
                        <span
                          className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 font-mono text-[10px] font-semibold uppercase ${
                            follow.instant_alerts_enabled
                              ? 'border-[#B7D7C4] bg-[#E7F3EC] text-[#14532D]'
                              : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#57534E]'
                          }`}
                        >
                          {follow.instant_alerts_enabled ? (
                            <>
                              <Bell size={10} /> Alerts On
                            </>
                          ) : (
                            <>
                              <BellOff size={10} /> Watchlist Preview
                            </>
                          )}
                        </span>
                      </div>

                      <h4 className="mt-2.5 font-display text-lg font-medium text-[#1C1917]">
                        {follow.counterparty_name}
                      </h4>
                      <p className="mt-0.5 text-xs text-[#57534E]">
                        {follow.counterparty_role ||
                          formatCounterpartyKindLabel(follow.counterparty_kind)}
                      </p>
                      <p className="mt-2 font-mono text-[10px] text-[#57534E] tabular-nums">
                        Following since {new Date(follow.created_at).toLocaleDateString()}
                      </p>
                    </div>

                    <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-[#EFEAE0] pt-3">
                      <button
                        type="button"
                        disabled={updatingId === follow.id}
                        onClick={() => void handleToggleFollowAlert(follow)}
                        className="inline-flex min-h-[34px] items-center gap-1.5 rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-1 text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                      >
                        {follow.instant_alerts_enabled ? (
                          <>
                            <BellOff size={12} /> Pause Alerts
                          </>
                        ) : canUseInstantAlerts ? (
                          <>
                            <Bell size={12} className="text-[#B85D19]" /> Enable Alerts
                          </>
                        ) : (
                          <>
                            <Lock size={12} className="text-[#B85D19]" /> Unlock Alerts
                          </>
                        )}
                      </button>

                      <button
                        type="button"
                        disabled={updatingId === follow.id}
                        onClick={() => void handleUnfollow(follow)}
                        className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2]/60 px-2.5 py-1 text-[11px] font-semibold text-[#7F1D1D] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                      >
                        <UserMinus size={12} />
                        <span>Unfollow</span>
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}

            {/* Recent Workspace Notifications History */}
            {notifications.length > 0 && (
              <div className="border-t border-[#E6DFD3] pt-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Bell size={14} className="text-[#B85D19]" />
                    <h3 className="font-display text-lg font-medium text-[#1C1917]">
                      Workspace Alert History ({notifications.length})
                    </h3>
                  </div>
                </div>
                <ul className="mt-3 space-y-2">
                  {notifications.map((notif) => (
                    <li
                      key={notif.id}
                      className={`flex flex-wrap items-center justify-between gap-3 rounded-xl border px-4 py-3 text-xs ${
                        notif.is_read
                          ? 'border-[#E6DFD3] bg-[#F3EFE6]/50'
                          : 'border-[#B85D19]/35 bg-white'
                      }`}
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          {!notif.is_read && (
                            <span
                              className="h-2 w-2 shrink-0 rounded-full bg-[#B85D19]"
                              aria-label="Unread"
                            />
                          )}
                          <span className="font-mono text-[10px] font-semibold uppercase text-[#B85D19]">
                            {notif.listing_type}
                          </span>
                          <span className="font-semibold text-[#1C1917]">
                            {notif.counterparty_name || 'Verified Counterparty'}
                          </span>
                          <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                            {new Date(notif.created_at).toLocaleDateString()}
                          </span>
                        </div>
                        <p className="mt-0.5 truncate text-sm font-medium text-[#1C1917]">
                          {notif.title}
                        </p>
                      </div>
                      <div className="flex shrink-0 items-center gap-2">
                        <Link
                          to={notif.listing_type === 'service' ? '/services' : '/opportunities'}
                          search={
                            notif.listing_type === 'opportunity'
                              ? { q: notif.title }
                              : undefined
                          }
                          className="font-semibold text-[#B85D19] hover:underline"
                        >
                          View Listing →
                        </Link>
                        {!notif.is_read && (
                          <button
                            type="button"
                            disabled={updatingId === notif.id}
                            onClick={() => void handleMarkNotificationRead(notif.id)}
                            className="rounded-lg border border-[#DDD4C4] bg-[#FAF8F5] px-2.5 py-1 text-[11px] font-semibold text-[#1C1917] transition hover:border-[#B85D19] hover:text-[#B85D19] disabled:opacity-50"
                          >
                            Mark as read
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        )}
      </div>
    </section>
  )
})

export default DashboardEngagementTabs
