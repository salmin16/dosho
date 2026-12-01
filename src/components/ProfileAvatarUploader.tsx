'use client'

import { memo, useEffect, useRef, useState } from 'react'
import { AlertCircle, CheckCircle2, Loader2, Trash2, Upload } from 'lucide-react'
import {
  removeMyProfileAvatar,
  uploadMyProfileAvatar,
} from '../lib/avatarUpload'
import CounterpartyAvatar from './CounterpartyAvatar'

export interface ProfileAvatarUploaderProps {
  avatarUrl?: string | null
  displayName?: string | null
  onUpdated: (nextAvatarUrl: string | null) => void
}

/**
 * Minimal warm-parchment Profile Picture / Company Logo uploader for Workspace Dashboard.
 * - Displays exact 72x72px frame (`1px solid #DDD4C4`, warm `#F3EFE6` initials monogram fallback).
 * - Minimal "Upload Photo" and "Remove" controls; client + server enforced JPEG/PNG/WebP <= 2MB,
 *   re-encoded to 400x400 square WebP/JPEG via Canvas to strip EXIF metadata.
 * - Strictly isolated from background live market/FX ticks (`React.memo`).
 */
const ProfileAvatarUploader = memo(function ProfileAvatarUploader({
  avatarUrl,
  displayName,
  onUpdated,
}: ProfileAvatarUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [optimisticUrl, setOptimisticUrl] = useState<string | null | undefined>(
    undefined,
  )
  const [busy, setBusy] = useState<'uploading' | 'removing' | null>(null)
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  useEffect(() => {
    setOptimisticUrl(undefined)
  }, [avatarUrl])

  const effectiveAvatarUrl =
    optimisticUrl !== undefined ? optimisticUrl : (avatarUrl ?? null)

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    // Clear input immediately so re-selecting the same file works cleanly
    e.target.value = ''
    if (!file) return

    setFeedback(null)
    setBusy('uploading')
    try {
      const res = await uploadMyProfileAvatar(file, effectiveAvatarUrl)
      if (res.error || !res.avatarUrl) {
        setFeedback({
          type: 'err',
          text: res.error || 'Unable to upload profile photo.',
        })
        return
      }
      setOptimisticUrl(res.avatarUrl)
      onUpdated(res.avatarUrl)
      setFeedback({
        type: 'ok',
        text: 'Profile photo updated (400×400 EXIF-stripped).',
      })
    } finally {
      setBusy(null)
    }
  }

  const handleRemove = async () => {
    setFeedback(null)
    setBusy('removing')
    try {
      const res = await removeMyProfileAvatar(effectiveAvatarUrl)
      if (!res.ok) {
        setFeedback({
          type: 'err',
          text: res.error || 'Could not remove profile photo.',
        })
        return
      }
      setOptimisticUrl(null)
      onUpdated(null)
      setFeedback({
        type: 'ok',
        text: 'Profile photo removed.',
      })
    } finally {
      setBusy(null)
    }
  }

  return (
    <div className="rounded-xl border border-[#E6DFD3] bg-white p-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-center gap-4">
          <CounterpartyAvatar
            src={effectiveAvatarUrl}
            name={displayName}
            size="lg"
          />
          <div className="min-w-0">
            <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
              Profile Picture / Company Logo
            </p>
            <p className="mt-1 font-sans text-xs text-[#57534E]">
              JPEG, PNG, or WebP up to 2 MB. Automatically square-cropped (400×400) with
              EXIF metadata stripped.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => void handleFileSelected(e)}
            className="sr-only"
            aria-label="Upload profile photo or company logo"
          />
          <button
            type="button"
            disabled={busy !== null}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 font-sans text-xs font-semibold text-[#FAF8F5] shadow-xs transition hover:bg-[#9E4D12] disabled:opacity-50"
          >
            {busy === 'uploading' ? (
              <Loader2 size={13} className="animate-spin" />
            ) : (
              <Upload size={13} />
            )}
            <span>
              {busy === 'uploading'
                ? 'Uploading...'
                : effectiveAvatarUrl
                  ? 'Change Photo'
                  : 'Upload Photo'}
            </span>
          </button>

          {effectiveAvatarUrl && (
            <button
              type="button"
              disabled={busy !== null}
              onClick={() => void handleRemove()}
              className="inline-flex min-h-[38px] items-center gap-1.5 rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3.5 py-2 font-sans text-xs font-semibold text-[#1C1917] transition hover:border-[#7F1D1D] hover:text-[#7F1D1D] disabled:opacity-50"
            >
              {busy === 'removing' ? (
                <Loader2 size={13} className="animate-spin" />
              ) : (
                <Trash2 size={13} />
              )}
              <span>{busy === 'removing' ? 'Removing...' : 'Remove'}</span>
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          role={feedback.type === 'err' ? 'alert' : 'status'}
          className={`mt-3 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs ${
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
    </div>
  )
})

export default ProfileAvatarUploader
