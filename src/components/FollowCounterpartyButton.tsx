'use client'

import { useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Bell,
  Check,
  Lock,
  UserPlus,
  X,
} from 'lucide-react'
import {
  followCounterparty,
  unfollowCounterparty,
  useFollowedCounterparties,
} from '../lib/counterpartyFollows'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'

export interface FollowCounterpartyButtonProps {
  counterpartyId: string
  counterpartyName: string
  counterpartyRole?: string | null
  counterpartyKind?: string
  size?: 'xs' | 'sm' | 'md'
  className?: string
}

export default function FollowCounterpartyButton({
  counterpartyId,
  counterpartyName,
  counterpartyRole = null,
  counterpartyKind = 'company',
  size = 'sm',
  className = '',
}: FollowCounterpartyButtonProps) {
  const { session, isAdmin } = useAuthState()
  const { subscriptionTier, isPaidActive } = useSubscription()
  const { follows, isFollowing } = useFollowedCounterparties()

  const [busy, setBusy] = useState(false)
  const [promptMode, setPromptMode] = useState<'auth' | 'upgrade' | null>(null)
  const [promptError, setPromptError] = useState<string | null>(null)

  // Never show Follow button for the signed-in user's own profile
  if (session?.user.id && session.user.id === counterpartyId) {
    return null
  }

  const following = isFollowing(counterpartyId)
  const canUseInstantAlerts =
    isAdmin ||
    (isPaidActive &&
      (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional'))

  const sizeClasses =
    size === 'xs'
      ? 'min-h-[28px] px-2.5 py-1 text-[10.5px] gap-1 rounded-full'
      : size === 'md'
        ? 'min-h-[40px] px-4 py-2 text-xs gap-1.5 rounded-xl'
        : 'min-h-[32px] px-3 py-1 text-[11px] gap-1.5 rounded-full'

  const iconSize = size === 'xs' ? 11 : size === 'md' ? 14 : 12

  const handleToggleFollow = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()

    if (!session) {
      setPromptError(null)
      setPromptMode('auth')
      return
    }

    if (busy) return

    if (following) {
      setBusy(true)
      try {
        await unfollowCounterparty(counterpartyId)
      } finally {
        setBusy(false)
      }
      return
    }

    // Explorer preview cap check (1 followed counterparty preview max)
    if (!canUseInstantAlerts && follows.length >= 1) {
      setPromptError(
        'Explorer accounts include 1 followed counterparty preview without real-time alerts. Upgrade to Operator Pro or Institutional / JV Desk to follow multiple profiles with instant notifications.',
      )
      setPromptMode('upgrade')
      return
    }

    setBusy(true)
    try {
      const res = await followCounterparty({
        counterpartyId,
        counterpartyName,
        counterpartyRole,
        counterpartyKind,
        instantAlertsEnabled: canUseInstantAlerts,
      })
      if (res.requiresUpgrade) {
        setPromptError(
          res.error ||
            'Upgrade to Operator Pro or Institutional / JV Desk to follow multiple profiles with instant alerts.',
        )
        setPromptMode('upgrade')
      }
    } finally {
      setBusy(false)
    }
  }

  return (
    <>
      <button
        type="button"
        disabled={busy}
        aria-pressed={following}
        onClick={handleToggleFollow}
        title={
          following
            ? `Following ${counterpartyName} — click to unfollow`
            : `Follow ${counterpartyName} for new opportunities and services`
        }
        className={`inline-flex shrink-0 items-center justify-center border font-sans font-semibold transition disabled:opacity-60 ${sizeClasses} ${
          following
            ? 'border-[#B85D19] bg-[#B85D19] text-[#FAF8F5] hover:bg-[#9E4D12]'
            : 'border-[#DDD4C4] bg-[#F3EFE6] text-[#1C1917] hover:border-[#B85D19] hover:bg-[#FAF8F5] hover:text-[#B85D19]'
        } ${className}`}
      >
        {following ? (
          <>
            <Check size={iconSize} strokeWidth={2.25} className="shrink-0" />
            <span>Following</span>
          </>
        ) : (
          <>
            <UserPlus size={iconSize} strokeWidth={2} className="shrink-0 text-[#B85D19]" />
            <span>Follow Profile</span>
          </>
        )}
      </button>

      {promptMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            promptMode === 'auth'
              ? 'Sign in to follow counterparty profile'
              : 'Upgrade to follow more counterparty profiles'
          }
          onClick={(e) => {
            e.preventDefault()
            e.stopPropagation()
            setPromptMode(null)
          }}
          className="fixed inset-0 z-[80] flex items-end justify-center p-0 sm:items-center sm:p-4"
        >
          <div className="absolute inset-0 bg-[#1C1917]/60 backdrop-blur-xs" />
          <div
            onClick={(e) => e.stopPropagation()}
            className="relative z-10 w-full max-w-md rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] p-6 text-left text-[#1C1917] shadow-2xl sm:rounded-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-[#F3EFE6] text-[#B85D19]">
                  {promptMode === 'auth' ? <Bell size={17} /> : <Lock size={17} />}
                </span>
                <h3 className="font-display text-xl font-medium text-[#1C1917]">
                  {promptMode === 'auth'
                    ? `Follow ${counterpartyName}`
                    : 'Unlock Unlimited Followed Profiles'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPromptMode(null)}
                aria-label="Close dialog"
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]"
              >
                <X size={15} />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#3F3F46]">
              {promptMode === 'auth'
                ? `Sign in to follow ${counterpartyName} and track new verified opportunities and technical services directly from your Dashboard.`
                : promptError ||
                  'Explorer accounts include 1 followed counterparty preview without instant alerts. Upgrade to Operator Pro or Institutional / JV Desk for unlimited followed profiles and real-time workspace notifications.'}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#E6DFD3] pt-4">
              <button
                type="button"
                onClick={() => setPromptMode(null)}
                className="min-h-[40px] rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
              >
                Close
              </button>
              {promptMode === 'auth' ? (
                <Link
                  to="/login"
                  onClick={() => setPromptMode(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>Sign In</span>
                  <ArrowRight size={14} />
                </Link>
              ) : (
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  onClick={() => setPromptMode(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>Upgrade Plan</span>
                  <ArrowRight size={14} />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  )
}
