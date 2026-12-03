'use client'

import { memo, useCallback, useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import {
  AlertCircle,
  CheckCircle2,
  Download,
  FileText,
  FolderLock,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  X,
} from 'lucide-react'
import { useLanguageUi } from '../i18n'
import {
  deleteOpportunityDataRoomItem,
  fetchOpportunityDataRoomItems,
  formatFileSizeLabel,
  formatJvDataRoomCategory,
  JV_DATA_ROOM_CATEGORIES,
  JV_DATA_ROOM_UPDATED_EVENT,
  uploadOpportunityDataRoomItem,
} from '../lib/jvDataRoom'
import type { JvDataRoomCategory, JvDataRoomItemRecord } from '../types/database'

export interface OwnerDataRoomManagerModalProps {
  opportunityId: string
  opportunityTitle: string
  mode: 'owner' | 'requester'
  canUpload?: boolean
  onClose: () => void
}

/**
 * Portal-mounted JV Data Room Modal for:
 * - Verified Listing Owners managing confidential documents on their Opportunities (`My Listings`)
 * - Approved Institutional Requesters viewing/downloading approved documents (`RFQs & Alerts`)
 * Strictly isolated from background live market/FX ticks (`React.memo` + `useI18n()` only).
 */
const OwnerDataRoomManagerModal = memo(function OwnerDataRoomManagerModal({
  opportunityId,
  opportunityTitle,
  mode,
  canUpload = false,
  onClose,
}: OwnerDataRoomManagerModalProps) {
  useLanguageUi()

  const [items, setItems] = useState<JvDataRoomItemRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [feedback, setFeedback] = useState<{
    type: 'ok' | 'err'
    text: string
  } | null>(null)

  // Owner upload form state
  const [docTitle, setDocTitle] = useState('')
  const [docCategory, setDocCategory] = useState<JvDataRoomCategory>(
    'JORC / Resource Report',
  )
  const [docSummary, setDocSummary] = useState('')
  const [docFile, setDocFile] = useState<File | null>(null)
  const [uploading, setUploading] = useState(false)
  const [deletingId, setDeletingId] = useState<string | null>(null)

  const loadItems = useCallback(async () => {
    setLoading(true)
    try {
      const list = await fetchOpportunityDataRoomItems(opportunityId)
      setItems(list)
    } finally {
      setLoading(false)
    }
  }, [opportunityId])

  useEffect(() => {
    void loadItems()
  }, [loadItems])

  useEffect(() => {
    const onUpdated = () => {
      void loadItems()
    }
    window.addEventListener(JV_DATA_ROOM_UPDATED_EVENT, onUpdated)
    return () => {
      window.removeEventListener(JV_DATA_ROOM_UPDATED_EVENT, onUpdated)
    }
  }, [loadItems])

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose()
    }
    document.addEventListener('keydown', onKey)
    document.body.style.overflow = 'hidden'
    return () => {
      document.removeEventListener('keydown', onKey)
      document.body.style.overflow = ''
    }
  }, [onClose])

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!docFile) {
      setFeedback({
        type: 'err',
        text: 'Select a PDF, DOCX, XLSX, CSV, PNG, JPEG, or ZIP file to upload.',
      })
      return
    }
    setFeedback(null)
    setUploading(true)
    try {
      const res = await uploadOpportunityDataRoomItem({
        opportunityId,
        title: docTitle,
        category: docCategory,
        summary: docSummary,
        file: docFile,
      })
      if (res.error || !res.item) {
        setFeedback({
          type: 'err',
          text: res.error || 'Could not upload Data Room document.',
        })
        return
      }
      setDocTitle('')
      setDocSummary('')
      setDocFile(null)
      setFeedback({
        type: 'ok',
        text: `"${res.item.title}" uploaded to private JV Data Room storage.`,
      })
      await loadItems()
    } finally {
      setUploading(false)
    }
  }

  const handleDelete = async (item: JvDataRoomItemRecord) => {
    setDeletingId(item.id)
    setFeedback(null)
    try {
      const res = await deleteOpportunityDataRoomItem(item)
      if (!res.ok) {
        setFeedback({
          type: 'err',
          text: res.error || 'Unable to remove document.',
        })
        return
      }
      setItems((prev) => prev.filter((x) => x.id !== item.id))
      setFeedback({
        type: 'ok',
        text: `"${item.title}" removed from this JV Data Room.`,
      })
    } finally {
      setDeletingId(null)
    }
  }

  const modal = (
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`JV Data Room — ${opportunityTitle}`}
      onClick={onClose}
      className="fixed inset-0 z-[85] flex items-end justify-center p-0 sm:items-center sm:p-4"
    >
      <div className="absolute inset-0 bg-[#1C1917]/65 backdrop-blur-xs" />

      <div
        onClick={(e) => e.stopPropagation()}
        className="relative z-10 flex max-h-[90dvh] w-full max-w-2xl flex-col overflow-hidden rounded-t-2xl border border-[#DDD4C4] bg-[#FAF8F5] text-[#1C1917] shadow-2xl sm:rounded-2xl"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-[#E6DFD3] bg-[#F3EFE6] px-5 py-4 sm:px-6">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1 font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                <FolderLock size={12} />
                {mode === 'owner'
                  ? 'Manage JV Data Room'
                  : 'Approved Institutional JV Data Room'}
              </span>
              {mode === 'requester' && (
                <span className="inline-flex items-center gap-1 rounded-full border border-[#B7D7C4] bg-[#E7F3EC] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#14532D]">
                  <ShieldCheck size={11} />
                  Approved Access
                </span>
              )}
            </div>
            <h3 className="mt-1 truncate font-display text-xl font-medium text-[#1C1917] sm:text-2xl">
              {opportunityTitle}
            </h3>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close JV Data Room modal"
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border border-[#DDD4C4] bg-white text-[#57534E] transition hover:border-[#1C1917] hover:text-[#1C1917]"
          >
            <X size={16} />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5 sm:p-6">
          {feedback && (
            <div
              role={feedback.type === 'err' ? 'alert' : 'status'}
              className={`flex items-start gap-2 rounded-xl border p-3 text-xs ${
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

          {/* Owner Upload Panel */}
          {mode === 'owner' && (
            canUpload ? (
              <form
                onSubmit={handleUpload}
                className="space-y-3 rounded-xl border border-[#DDD4C4] bg-white p-4"
              >
                <p className="font-mono text-[10px] font-semibold uppercase tracking-[0.14em] text-[#B85D19]">
                  Add Confidential Document (Private Storage · Owner + Approved Institutional Only)
                </p>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <div>
                    <label
                      htmlFor="modal-dr-title"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      Document Title *
                    </label>
                    <input
                      id="modal-dr-title"
                      type="text"
                      required
                      maxLength={180}
                      value={docTitle}
                      onChange={(e) => setDocTitle(e.target.value)}
                      placeholder="e.g. Geita Core Assay Lab Report"
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="modal-dr-cat"
                      className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                    >
                      Category *
                    </label>
                    <select
                      id="modal-dr-cat"
                      value={docCategory}
                      onChange={(e) =>
                        setDocCategory(e.target.value as JvDataRoomCategory)
                      }
                      className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                    >
                      {JV_DATA_ROOM_CATEGORIES.map((cat) => (
                        <option key={cat} value={cat}>
                          {formatJvDataRoomCategory(cat)}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label
                    htmlFor="modal-dr-summary"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    Brief Summary (Optional)
                  </label>
                  <input
                    id="modal-dr-summary"
                    type="text"
                    maxLength={500}
                    value={docSummary}
                    onChange={(e) => setDocSummary(e.target.value)}
                    placeholder="Prepared by, date, or technical scope"
                    className="mt-1 min-h-[40px] w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] focus:border-[#B85D19] focus:bg-white focus:outline-none"
                  />
                </div>

                <div>
                  <label
                    htmlFor="modal-dr-file"
                    className="block font-mono text-[10px] font-semibold uppercase tracking-wider text-[#57534E]"
                  >
                    File (PDF, DOCX, XLSX, CSV, PNG, JPEG, ZIP · Max 25 MB) *
                  </label>
                  <input
                    id="modal-dr-file"
                    type="file"
                    required
                    accept=".pdf,.docx,.xlsx,.csv,.png,.jpg,.jpeg,.zip"
                    onChange={(e) => setDocFile(e.target.files?.[0] ?? null)}
                    className="mt-1 block w-full rounded-xl border border-[#DDD4C4] bg-[#FAF8F5] px-3 py-2 text-xs text-[#1C1917] file:mr-3 file:rounded-lg file:border-0 file:bg-[#1C1917] file:px-3 py-1 file:text-xs file:font-semibold file:text-[#FAF8F5]"
                  />
                </div>

                <div className="flex justify-end">
                  <button
                    type="submit"
                    disabled={uploading}
                    className="inline-flex min-h-[40px] items-center gap-1.5 rounded-xl bg-[#B85D19] px-4 py-2 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12] disabled:opacity-50"
                  >
                    {uploading ? (
                      <Loader2 size={14} className="animate-spin" />
                    ) : (
                      <Upload size={14} />
                    )}
                    <span>{uploading ? 'Uploading...' : 'Upload Document'}</span>
                  </button>
                </div>
              </form>
            ) : (
              <div className="rounded-xl border border-[#E6C57A] bg-[#FEF3C7] p-3.5 text-xs text-[#78350F]">
                Verified Counterparty standing is required to upload new documents to this
                Opportunity&apos;s JV Data Room.
              </div>
            )
          )}

          {/* Documents List */}
          <div>
            <div className="flex items-center justify-between gap-2">
              <h4 className="font-mono text-[10.5px] font-semibold uppercase tracking-[0.14em] text-[#57534E]">
                Confidential Files ({items.length})
              </h4>
              <span className="font-mono text-[10px] text-[#57534E]">
                5-Min Signed Private Links
              </span>
            </div>

            {loading ? (
              <div className="mt-4 flex items-center justify-center gap-2 py-8 text-xs text-[#57534E]">
                <Loader2 size={15} className="animate-spin text-[#B85D19]" />
                <span>Loading confidential Data Room files...</span>
              </div>
            ) : items.length === 0 ? (
              <div className="mt-3 rounded-xl border border-dashed border-[#DDD4C4] bg-[#F3EFE6]/60 p-6 text-center text-xs text-[#57534E]">
                {mode === 'owner'
                  ? 'No confidential documents uploaded yet for this Opportunity.'
                  : 'No confidential documents are currently available in this Data Room (or your access/plan has changed).'}
              </div>
            ) : (
              <ul className="mt-3 space-y-2.5">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex flex-col justify-between gap-3 rounded-xl border border-[#E6DFD3] bg-white p-3.5 sm:flex-row sm:items-center"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="rounded-full border border-[#DDD4C4] bg-[#F3EFE6] px-2 py-0.5 font-mono text-[10px] font-semibold text-[#B85D19]">
                          {formatJvDataRoomCategory(item.category)}
                        </span>
                        {item.file_size_bytes ? (
                          <span className="font-mono text-[10px] text-[#57534E] tabular-nums">
                            {formatFileSizeLabel(item.file_size_bytes)}
                          </span>
                        ) : null}
                      </div>
                      <p className="mt-1 flex items-center gap-1.5 font-sans text-sm font-semibold text-[#1C1917]">
                        <FileText size={14} className="shrink-0 text-[#B85D19]" />
                        <span className="truncate">{item.title}</span>
                      </p>
                      {item.summary && (
                        <p className="mt-0.5 text-xs text-[#57534E]">{item.summary}</p>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-2">
                      {item.signedUrl ? (
                        <a
                          href={item.signedUrl}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg bg-[#B85D19] px-3 py-1 text-xs font-semibold text-[#FAF8F5] transition hover:bg-[#9E4D12]"
                        >
                          <Download size={12} />
                          <span>Download</span>
                        </a>
                      ) : (
                        <span className="font-mono text-[10px] text-[#57534E]">
                          Unavailable
                        </span>
                      )}
                      {mode === 'owner' && (
                        <button
                          type="button"
                          disabled={deletingId === item.id}
                          onClick={() => void handleDelete(item)}
                          className="inline-flex min-h-[34px] items-center gap-1 rounded-lg border border-[#E5B4B4] bg-[#FEE2E2]/60 px-2.5 py-1 text-xs font-semibold text-[#7F1D1D] transition hover:bg-[#FEE2E2] disabled:opacity-50"
                        >
                          <Trash2 size={12} />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </div>
      </div>
    </div>
  )

  return typeof document !== 'undefined' ? createPortal(modal, document.body) : null
})

export default OwnerDataRoomManagerModal
