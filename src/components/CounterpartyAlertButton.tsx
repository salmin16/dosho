'use client'

import { useEffect, useRef, useState } from 'react'
import { Link } from '@tanstack/react-router'
import {
  ArrowRight,
  Bell,
  BellOff,
  BellPlus,
  ChevronDown,
  Lock,
  UserMinus,
  X,
} from 'lucide-react'
import {
  followCounterparty,
  toggleCounterpartyAlerts,
  unfollowCounterparty,
  useFollowedCounterparties,
} from '../lib/counterpartyFollows'
import { useLanguageUi } from '../i18n'
import { useSubscription } from '../lib/subscriptions'
import { useAuthState } from '../lib/supabaseAuth'

export interface CounterpartyAlertButtonProps {
  counterpartyId: string
  counterpartyName: string
  counterpartyRole?: string | null
  counterpartyKind?: string
  size?: 'xs' | 'sm' | 'md'
  alignMenu?: 'left' | 'right'
  className?: string
}

/**
 * Single 3-state multifunction Counterparty Alert Control:
 *  - Not following:     "Follow · Alerts On" (warm parchment #FAF8F5 / #1C1917)
 *  - Following + On:    "Alerts On"          (active copper #FDF6EE / #B85D19 / #9A470E)
 *                       → Popover: "Mute Alerts (Alerts Off)" | "Unfollow"
 *  - Following + Off:   "Alerts Off"         (muted warm stone #EFEAE0 / #D6CEC0 / #57534E)
 *                       → Popover: "Resume Alerts (Alerts On)" | "Unfollow"
 *
 * Strictly isolated from background live market/FX price ticks.
 */
export default function CounterpartyAlertButton({
  counterpartyId,
  counterpartyName,
  counterpartyRole = null,
  counterpartyKind = 'company',
  size = 'sm',
  alignMenu = 'right',
  className = '',
}: CounterpartyAlertButtonProps) {
  const { ui } = useLanguageUi()
  const { session, isAdmin } = useAuthState()
  const { subscriptionTier, isPaidActive } = useSubscription()
  const { follows, refresh } = useFollowedCounterparties()

  const [menuOpen, setMenuOpen] = useState(false)
  const [busy, setBusy] = useState(false)
  const [promptMode, setPromptMode] = useState<'auth' | 'upgrade' | null>(null)
  const [promptMessage, setPromptMessage] = useState<string | null>(null)
  const containerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    if (!menuOpen) return
    const handlePointerDown = (e: MouseEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setMenuOpen(false)
      }
    }
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setMenuOpen(false)
    }
    document.addEventListener('mousedown', handlePointerDown)
    document.addEventListener('keydown', handleKeyDown)
    return () => {
      document.removeEventListener('mousedown', handlePointerDown)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [menuOpen])

  // Never render Follow control for the signed-in user's own profile
  if (session?.user.id && session.user.id === counterpartyId) {
    return null
  }

  const followRecord = follows.find((f) => f.counterparty_id === counterpartyId) ?? null
  const isFollowing = Boolean(followRecord)
  const alertsOn = Boolean(followRecord?.instant_alerts_enabled)

  const canUseInstantAlerts =
    isAdmin ||
    (isPaidActive &&
      (subscriptionTier === 'operator_pro' || subscriptionTier === 'institutional'))

  const sizeClasses =
    size === 'xs'
      ? 'min-h-[28px] px-2.5 py-1 text-[10.5px] gap-1'
      : size === 'md'
        ? 'min-h-[38px] px-3.5 py-1.5 text-xs gap-1.5'
        : 'min-h-[32px] px-3 py-1 text-[11px] gap-1.5'

  const iconSize = size === 'xs' ? 11 : size === 'md' ? 13 : 12

  const handlePrimaryClick = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()

    if (!session) {
      setPromptMessage(null)
      setPromptMode('auth')
      return
    }

    if (busy) return

    if (isFollowing) {
      setMenuOpen((v) => !v)
      return
    }

    // Not following yet: create followed_counterparties record
    if (!canUseInstantAlerts && follows.length >= 1) {
      setPromptMessage(
        'Explorer accounts include 1 followed counterparty preview (Alerts Off). Upgrade to Operator Pro or Institutional / JV Desk to follow unlimited profiles with active workspace alerts.',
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
        setPromptMessage(
          res.error ||
            'Upgrade to Operator Pro or Institutional / JV Desk to follow unlimited verified profiles with instant alerts.',
        )
        setPromptMode('upgrade')
      } else {
        await refresh(true)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleToggleAlerts = async (
    e: React.MouseEvent<HTMLButtonElement>,
    nextEnabled: boolean,
  ) => {
    e.preventDefault()
    e.stopPropagation()
    setMenuOpen(false)

    if (!followRecord || busy) return

    if (nextEnabled && !canUseInstantAlerts) {
      setPromptMessage(
        'Instant workspace alerts are available on Operator Pro and Institutional / JV Desk plans. Upgrade to resume real-time alerts when this verified counterparty publishes.',
      )
      setPromptMode('upgrade')
      return
    }

    setBusy(true)
    try {
      const res = await toggleCounterpartyAlerts(followRecord.id, nextEnabled)
      if (res.requiresUpgrade) {
        setPromptMessage(
          res.error ||
            'Upgrade to Operator Pro or Institutional / JV Desk to enable instant alerts.',
        )
        setPromptMode('upgrade')
      } else {
        await refresh(true)
      }
    } finally {
      setBusy(false)
    }
  }

  const handleUnfollow = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.preventDefault()
    e.stopPropagation()
    setMenuOpen(false)

    if (!followRecord || busy) return

    setBusy(true)
    try {
      await unfollowCounterparty(counterpartyId)
      await refresh(true)
    } finally {
      setBusy(false)
    }
  }

  const stateClasses = !isFollowing
    ? 'border-[#1C1917] bg-[#FAF8F5] text-[#1C1917] hover:border-[#B85D19] hover:text-[#B85D19]'
    : alertsOn
      ? 'border-[#B85D19] bg-[#FDF6EE] text-[#9A470E] hover:bg-[#FAF0E2]'
      : 'border-[#D6CEC0] bg-[#EFEAE0] text-[#57534E] hover:border-[#1C1917]/40 hover:text-[#1C1917]'

  return (
    <div
      ref={containerRef}
      className={`relative inline-flex max-w-full shrink-0 ${className}`}
      onClick={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        disabled={busy}
        aria-haspopup={isFollowing ? 'menu' : undefined}
        aria-expanded={isFollowing ? menuOpen : undefined}
        onClick={handlePrimaryClick}
        title={
          !isFollowing
            ? `Follow ${counterpartyName} and turn on publication alerts`
            : alertsOn
              ? `Alerts On for ${counterpartyName} — click to mute or unfollow`
              : `Alerts Off for ${counterpartyName} — click to resume or unfollow`
        }
        className={`inline-flex max-w-full shrink-0 items-center justify-center rounded-full border font-sans font-semibold whitespace-nowrap transition disabled:opacity-60 ${sizeClasses} ${stateClasses}`}
      >
        {!isFollowing ? (
          <>
            <BellPlus size={iconSize} strokeWidth={2} className="shrink-0 text-[#B85D19]" />
            <span>{ui('Follow · Alerts On', 'Fuata · Arifa Washa', 'Seguir · Alertas')}</span>
          </>
        ) : alertsOn ? (
          <>
            <Bell size={iconSize} strokeWidth={2} className="shrink-0 text-[#B85D19]" />
            <span>{ui('Alerts On', 'Arifa Zimewashwa', 'Alertas Activas')}</span>
            <ChevronDown size={iconSize} className="shrink-0 opacity-75" />
          </>
        ) : (
          <>
            <BellOff size={iconSize} strokeWidth={2} className="shrink-0 text-[#57534E]" />
            <span>{ui('Alerts Off', 'Arifa Zimezimwa', 'Alertas Apagadas')}</span>
            <ChevronDown size={iconSize} className="shrink-0 opacity-75" />
          </>
        )}
      </button>

      {/* Compact 2-Option Management Popover */}
      {isFollowing && menuOpen && (
        <div
          role="menu"
          aria-label={`Manage alerts for ${counterpartyName}`}
          className={`absolute top-full z-40 mt-1.5 w-52 overflow-hidden rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] p-1 text-left text-[#1C1917] shadow-lg ${
            alignMenu === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          {alertsOn ? (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => void handleToggleAlerts(e, false)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#1C1917] transition hover:bg-[#EFEAE0]"
            >
              <BellOff size={13} className="shrink-0 text-[#57534E]" />
              <span>{ui('Mute Alerts (Alerts Off)', 'Zima Arifa', 'Silenciar Alertas')}</span>
            </button>
          ) : (
            <button
              type="button"
              role="menuitem"
              onClick={(e) => void handleToggleAlerts(e, true)}
              className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#9A470E] transition hover:bg-[#FDF6EE]"
            >
              {canUseInstantAlerts ? (
                <Bell size={13} className="shrink-0 text-[#B85D19]" />
              ) : (
                <Lock size={13} className="shrink-0 text-[#B85D19]" />
              )}
              <span>{ui('Resume Alerts (Alerts On)', 'Washa Arifa', 'Reanudar Alertas')}</span>
            </button>
          )}

          <div className="my-1 border-t border-[#E6DFD3]" />

          <button
            type="button"
            role="menuitem"
            onClick={(e) => void handleUnfollow(e)}
            className="flex w-full items-center gap-2 rounded-lg px-3 py-2 text-xs font-medium text-[#7F1D1D] transition hover:bg-[#FEE2E2]/70"
          >
            <UserMinus size={13} className="shrink-0" />
            <span>{ui('Unfollow', 'Acha Kufuata', 'Dejar de Seguir')}</span>
          </button>
        </div>
      )}

      {/* Auth / Upgrade Prompt Dialog */}
      {promptMode && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            promptMode === 'auth'
              ? ui('Sign in to follow verified counterparty', 'Ingia ili kumfuata mshirika', 'Inicie sesión para seguir')
              : ui('Upgrade to enable instant counterparty alerts', 'Boresha mpango kuwasha arifa', 'Mejore su plan para alertas')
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
                    ? `${ui('Follow', 'Fuata', 'Seguir')} ${counterpartyName}`
                    : ui('Unlock Instant Counterparty Alerts', 'Fungua Arifa za Papo Hapo', 'Desbloquee Alertas Instantáneas')}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPromptMode(null)}
                aria-label={ui('Close dialog', 'Funga dirisha', 'Cerrar')}
                className="flex h-8 w-8 items-center justify-center rounded-lg border border-[#DDD4C4] bg-white text-[#57534E] hover:border-[#1C1917] hover:text-[#1C1917]"
              >
                <X size={15} />
              </button>
            </div>

            <p className="mt-3 text-sm leading-relaxed text-[#3F3F46]">
              {promptMode === 'auth'
                ? ui(
                    `Sign in to follow ${counterpartyName} and receive workspace alerts when they publish new Opportunities or Technical Services.`,
                    `Ingia ili kumfuata ${counterpartyName} na kupokea arifa anapochapisha Fursa au Huduma mpya.`,
                    `Inicie sesión para seguir a ${counterpartyName} y recibir alertas cuando publique nuevas Oportunidades o Servicios.`,
                  )
                : promptMessage ||
                  ui(
                    'Explorer accounts include 1 followed counterparty preview without instant alerts. Upgrade to Operator Pro or Institutional / JV Desk for unlimited follows and active workspace alerts.',
                    'Akaunti ya Explorer inajumuisha mshirika 1 wa majaribio bila arifa. Boresha hadi Operator Pro au Institutional / JV Desk kwa ufuatiliaji usio na kikomo na arifa hai.',
                    'Las cuentas Explorer incluyen 1 seguimiento sin alertas instantáneas. Mejore a Operator Pro o Institutional / JV Desk para seguimientos ilimitados.',
                  )}
            </p>

            <div className="mt-5 flex flex-wrap items-center justify-end gap-2 border-t border-[#E6DFD3] pt-4">
              <button
                type="button"
                onClick={() => setPromptMode(null)}
                className="min-h-[40px] rounded-xl border border-[#DDD4C4] bg-white px-4 py-2 text-xs font-semibold text-[#1C1917] transition hover:border-[#1C1917]"
              >
                {ui('Close', 'Funga', 'Cerrar')}
              </button>
              {promptMode === 'auth' ? (
                <Link
                  to="/login"
                  onClick={() => setPromptMode(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Sign In', 'Ingia', 'Iniciar sesión')}</span>
                  <ArrowRight size={14} />
                </Link>
              ) : (
                <Link
                  to="/pricing"
                  search={{ plan: 'pro', checkout: '1' } as unknown as undefined}
                  onClick={() => setPromptMode(null)}
                  className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                >
                  <span>{ui('Upgrade Plan', 'Boresha Mpango', 'Mejorar Plan')}</span>
                  <ArrowRight size={14} />
                </Link>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
