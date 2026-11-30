'use client'

import { useCallback, useEffect, useMemo, useState } from 'react'
import { sanitizeString } from './securityValidators'
import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { useAuthState, waitForAuthReady } from './supabaseAuth'
import type {
  FollowedCounterpartyRecord,
  UserNotificationRecord,
} from '../types/database'

export const FOLLOWS_UPDATED_EVENT = 'mineconnect:follows-updated'

function notifyFollowsUpdated(): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent(FOLLOWS_UPDATED_EVENT))
  }
}

/**
 * Resolves a stable identifier for a Verified Counterparty profile:
 * uses the user's Supabase UUID when available (so database publish triggers match automatically),
 * otherwise falls back to a deterministic slug for curated directory counterparties.
 */
export function buildCounterpartyProfileId(input: {
  ownerId?: string | null
  fallbackKey?: string | null
  name: string
}): string {
  const uid = (input.ownerId || '').trim()
  if (uid) return uid
  const key = (input.fallbackKey || input.name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64)
  return `profile:${key || 'verified-counterparty'}`
}

export async function fetchMyFollowedCounterparties(): Promise<
  FollowedCounterpartyRecord[]
> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) return []
  const supabase = getSupabaseClient()
  if (!supabase) return []

  const { data, error } = await supabase
    .from('followed_counterparties')
    .select('*')
    .eq('follower_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(100)

  if (error || !data) return []
  return data as FollowedCounterpartyRecord[]
}

export async function fetchMyUserNotifications(): Promise<
  UserNotificationRecord[]
> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) return []
  const supabase = getSupabaseClient()
  if (!supabase) return []

  const { data, error } = await supabase
    .from('user_notifications')
    .select('*')
    .eq('user_id', session.user.id)
    .order('created_at', { ascending: false })
    .limit(40)

  if (error || !data) return []
  return data as UserNotificationRecord[]
}

export async function markUserNotificationRead(
  notificationId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const { error } = await supabase
    .from('user_notifications')
    .update({ is_read: true })
    .eq('id', notificationId)
    .eq('user_id', session.user.id)

  if (error) return { ok: false, error: error.message }
  notifyFollowsUpdated()
  return { ok: true }
}

export async function followCounterparty(input: {
  counterpartyId: string
  counterpartyName: string
  counterpartyRole?: string | null
  counterpartyKind?: string
  instantAlertsEnabled: boolean
}): Promise<{
  follow?: FollowedCounterpartyRecord
  error?: string
  requiresUpgrade?: boolean
}> {
  const session = await waitForAuthReady()
  if (!session) {
    return { error: 'Sign in to follow verified counterparty profiles.' }
  }
  if (!isSupabaseConfigured()) {
    return { error: 'Service connection is not configured.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const cleanId = sanitizeString(input.counterpartyId, 120)
  const cleanName = sanitizeString(input.counterpartyName, 160)
  if (!cleanId || !cleanName) {
    return { error: 'Invalid counterparty profile.' }
  }

  const { data, error } = await supabase
    .from('followed_counterparties')
    .insert({
      follower_id: session.user.id,
      counterparty_id: cleanId,
      counterparty_name: cleanName,
      counterparty_role: input.counterpartyRole
        ? sanitizeString(input.counterpartyRole, 120)
        : null,
      counterparty_kind: sanitizeString(input.counterpartyKind || 'company', 60),
      instant_alerts_enabled: Boolean(input.instantAlertsEnabled),
    })
    .select('*')
    .single()

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to follow counterparty.'
    if (/duplicate key|unique/i.test(rawMsg)) {
      notifyFollowsUpdated()
      return {}
    }
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        requiresUpgrade: true,
        error:
          'Explorer accounts include 1 followed counterparty preview without instant alerts. Upgrade to Operator Pro or Institutional / JV Desk to follow multiple profiles with real-time alerts.',
      }
    }
    return { error: rawMsg }
  }

  notifyFollowsUpdated()
  return { follow: data as FollowedCounterpartyRecord }
}

export async function unfollowCounterparty(
  counterpartyId: string,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { ok: false, error: 'Database unavailable.' }

  const { error } = await supabase
    .from('followed_counterparties')
    .delete()
    .eq('follower_id', session.user.id)
    .eq('counterparty_id', counterpartyId)

  if (error) return { ok: false, error: error.message }
  notifyFollowsUpdated()
  return { ok: true }
}

export async function toggleCounterpartyAlerts(
  followId: string,
  enabled: boolean,
): Promise<{
  follow?: FollowedCounterpartyRecord
  error?: string
  requiresUpgrade?: boolean
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const { data, error } = await supabase
    .from('followed_counterparties')
    .update({ instant_alerts_enabled: enabled })
    .eq('id', followId)
    .eq('follower_id', session.user.id)
    .select('*')
    .single()

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to update alert preference.'
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        requiresUpgrade: true,
        error:
          'Real-time alerts require an active Operator Pro or Institutional / JV Desk subscription.',
      }
    }
    return { error: rawMsg }
  }

  notifyFollowsUpdated()
  return { follow: data as FollowedCounterpartyRecord }
}

export async function saveFollowedCounterpartyNote(
  followId: string,
  rawNote: string,
): Promise<{
  follow?: FollowedCounterpartyRecord
  error?: string
  requiresUpgrade?: boolean
}> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { error: 'Authentication required.' }
  }
  const supabase = getSupabaseClient()
  if (!supabase) return { error: 'Database unavailable.' }

  const cleanNote = sanitizeString(rawNote, 1000)
  const noteValue = cleanNote.length > 0 ? cleanNote : null

  const { data, error } = await supabase
    .from('followed_counterparties')
    .update({ private_note: noteValue })
    .eq('id', followId)
    .eq('follower_id', session.user.id)
    .select('*')
    .single()

  if (error || !data) {
    const rawMsg = error?.message || 'Unable to save private note.'
    if (/row-level security|policy|permission/i.test(rawMsg)) {
      return {
        requiresUpgrade: true,
        error:
          'Private counterparty notes are available on active Operator Pro and Institutional / JV Desk plans.',
      }
    }
    return { error: rawMsg }
  }

  notifyFollowsUpdated()
  return { follow: data as FollowedCounterpartyRecord }
}

// Shared module-level cache so multiple cards/modals share one query per session
let cachedFollowerId: string | null = null
let cachedFollows: FollowedCounterpartyRecord[] = []
let inFlightPromise: Promise<FollowedCounterpartyRecord[]> | null = null

async function loadFollowsShared(
  uid: string,
  force = false,
): Promise<FollowedCounterpartyRecord[]> {
  if (!force && cachedFollowerId === uid && cachedFollows.length >= 0 && inFlightPromise === null) {
    // Allow first load when cachedFollowerId hasn't fetched yet
  }
  if (!force && inFlightPromise && cachedFollowerId === uid) {
    return inFlightPromise
  }
  cachedFollowerId = uid
  inFlightPromise = fetchMyFollowedCounterparties()
    .then((rows) => {
      if (cachedFollowerId === uid) {
        cachedFollows = rows
      }
      return rows
    })
    .finally(() => {
      inFlightPromise = null
    })
  return inFlightPromise
}

/**
 * Lightweight hook isolated from live market/FX ticks.
 * Shares a single deduplicated query across all mounted Follow buttons & Dashboard tabs.
 */
export function useFollowedCounterparties() {
  const { session } = useAuthState()
  const userId = session?.user.id ?? null

  const [follows, setFollows] = useState<FollowedCounterpartyRecord[]>(() =>
    userId && cachedFollowerId === userId ? cachedFollows : [],
  )
  const [loading, setLoading] = useState<boolean>(Boolean(userId))

  const refresh = useCallback(
    async (force = true) => {
      if (!userId) {
        cachedFollowerId = null
        cachedFollows = []
        setFollows([])
        setLoading(false)
        return
      }
      try {
        const rows = await loadFollowsShared(userId, force)
        setFollows(rows)
      } finally {
        setLoading(false)
      }
    },
    [userId],
  )

  useEffect(() => {
    void refresh(false)
  }, [refresh])

  useEffect(() => {
    const onUpdated = () => {
      void refresh(true)
    }
    window.addEventListener(FOLLOWS_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(FOLLOWS_UPDATED_EVENT, onUpdated)
    }
  }, [refresh])

  const followedIdSet = useMemo(
    () => new Set(follows.map((f) => f.counterparty_id)),
    [follows],
  )

  const isFollowing = useCallback(
    (counterpartyId: string) => followedIdSet.has(counterpartyId),
    [followedIdSet],
  )

  return {
    follows,
    followedIdSet,
    isFollowing,
    loading,
    refresh,
  }
}
