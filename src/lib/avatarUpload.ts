import { getSupabaseClient, isSupabaseConfigured } from './supabaseClient'
import { patchCachedProfileAvatar, waitForAuthReady } from './supabaseAuth'

export const AVATAR_STORAGE_BUCKET = 'avatars'
export const AVATAR_MAX_BYTES = 2 * 1024 * 1024 // 2 MB
export const AVATAR_TARGET_PX = 400
export const AVATAR_UPDATED_EVENT = 'mineconnect:avatar-updated'

export const AVATAR_ALLOWED_MIME_TYPES = new Set([
  'image/jpeg',
  'image/png',
  'image/webp',
])

const BLOCKED_EXTENSION_RE =
  /\.(svg|svgz|html?|xhtml|js|mjs|cjs|ts|xml|php|exe|sh|bat|cmd|msi|dll|ps1)$/i
const ALLOWED_EXTENSION_RE = /\.(jpe?g|png|webp)$/i

function notifyAvatarUpdated(avatarUrl: string | null): void {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(AVATAR_UPDATED_EVENT, { detail: { avatarUrl } }),
    )
  }
}

export function isSafeHttpAvatarUrl(url?: string | null): url is string {
  if (typeof url !== 'string') return false
  const clean = url.trim()
  if (!clean || clean.length > 1000) return false
  return /^https?:\/\//i.test(clean)
}

export function getInitialsMonogram(name?: string | null): string {
  const clean = (name || '').trim()
  if (!clean) return 'MC'
  const parts = clean
    .replace(/[^a-zA-Z0-9\s]+/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return 'MC'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase()
}

/**
 * Inspects file magic bytes to verify genuine JPEG, PNG, or WebP payload
 * (blocks disguised SVG, HTML, or executable files renamed to .jpg/.png).
 */
async function hasValidRasterMagicBytes(file: File): Promise<boolean> {
  try {
    const headerBuf = await file.slice(0, 12).arrayBuffer()
    const bytes = new Uint8Array(headerBuf)
    if (bytes.length < 12) return false

    // JPEG: FF D8 FF
    const isJpeg = bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    // PNG: 89 50 4E 47 0D 0A 1A 0A
    const isPng =
      bytes[0] === 0x89 &&
      bytes[1] === 0x50 &&
      bytes[2] === 0x4e &&
      bytes[3] === 0x47 &&
      bytes[4] === 0x0d &&
      bytes[5] === 0x0a &&
      bytes[6] === 0x1a &&
      bytes[7] === 0x0a
    // WebP: RIFF....WEBP
    const isWebp =
      bytes[0] === 0x52 &&
      bytes[1] === 0x49 &&
      bytes[2] === 0x46 &&
      bytes[3] === 0x46 &&
      bytes[8] === 0x57 &&
      bytes[9] === 0x45 &&
      bytes[10] === 0x42 &&
      bytes[11] === 0x50

    return isJpeg || isPng || isWebp
  } catch {
    return false
  }
}

export async function validateAvatarFile(
  file: File,
): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!file || file.size <= 0) {
    return { ok: false, error: 'Please select a valid image file.' }
  }
  if (file.size > AVATAR_MAX_BYTES) {
    return {
      ok: false,
      error: 'Image exceeds the 2 MB maximum size limit.',
    }
  }
  if (BLOCKED_EXTENSION_RE.test(file.name)) {
    return {
      ok: false,
      error: 'SVG, HTML, and executable files are strictly blocked. Upload JPEG, PNG, or WebP only.',
    }
  }
  if (!AVATAR_ALLOWED_MIME_TYPES.has(file.type)) {
    return {
      ok: false,
      error: 'Unsupported image format. Only JPEG, PNG, and WebP images are permitted.',
    }
  }
  if (!ALLOWED_EXTENSION_RE.test(file.name)) {
    return {
      ok: false,
      error: 'File extension must be .jpg, .jpeg, .png, or .webp.',
    }
  }
  const magicOk = await hasValidRasterMagicBytes(file)
  if (!magicOk) {
    return {
      ok: false,
      error: 'File signature does not match a valid JPEG, PNG, or WebP image.',
    }
  }
  return { ok: true }
}

/**
 * Center-crops and re-encodes an uploaded image into a clean 400x400 square
 * WebP (or JPEG fallback) via HTML5 Canvas, stripping all EXIF/GPS/XMP metadata.
 */
async function reencodeAvatarSquare400(file: File): Promise<{
  blob: Blob
  contentType: 'image/webp' | 'image/jpeg'
  extension: 'webp' | 'jpg'
}> {
  const objectUrl = URL.createObjectURL(file)
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image()
      el.onload = () => resolve(el)
      el.onerror = () => reject(new Error('Could not decode selected image.'))
      el.src = objectUrl
    })

    const srcW = img.naturalWidth || img.width
    const srcH = img.naturalHeight || img.height
    if (!srcW || !srcH) {
      throw new Error('Selected image has invalid dimensions.')
    }

    const side = Math.min(srcW, srcH)
    const sx = Math.floor((srcW - side) / 2)
    const sy = Math.floor((srcH - side) / 2)

    const canvas = document.createElement('canvas')
    canvas.width = AVATAR_TARGET_PX
    canvas.height = AVATAR_TARGET_PX
    const ctx = canvas.getContext('2d')
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable.')
    }

    // Fill warm parchment ground so transparent PNGs render cleanly without dark halos
    ctx.fillStyle = '#FAF8F5'
    ctx.fillRect(0, 0, AVATAR_TARGET_PX, AVATAR_TARGET_PX)
    ctx.imageSmoothingEnabled = true
    ctx.imageSmoothingQuality = 'high'
    ctx.drawImage(
      img,
      sx,
      sy,
      side,
      side,
      0,
      0,
      AVATAR_TARGET_PX,
      AVATAR_TARGET_PX,
    )

    const tryEncode = (
      mime: 'image/webp' | 'image/jpeg',
      quality: number,
    ): Promise<Blob | null> =>
      new Promise((resolve) => {
        canvas.toBlob((blob) => resolve(blob), mime, quality)
      })

    const webpBlob = await tryEncode('image/webp', 0.86)
    if (webpBlob && webpBlob.type === 'image/webp' && webpBlob.size > 0) {
      return {
        blob: webpBlob,
        contentType: 'image/webp',
        extension: 'webp',
      }
    }

    const jpegBlob = await tryEncode('image/jpeg', 0.88)
    if (jpegBlob && jpegBlob.size > 0) {
      return {
        blob: jpegBlob,
        contentType: 'image/jpeg',
        extension: 'jpg',
      }
    }

    throw new Error('Failed to encode processed profile image.')
  } finally {
    URL.revokeObjectURL(objectUrl)
  }
}

function extractAvatarObjectPath(
  avatarUrl: string | null | undefined,
  userId: string,
): string | null {
  if (!avatarUrl) return null
  const marker = `/storage/v1/object/public/${AVATAR_STORAGE_BUCKET}/`
  const idx = avatarUrl.indexOf(marker)
  if (idx < 0) return null
  const rawPath = avatarUrl.slice(idx + marker.length).split('?')[0].trim()
  if (!rawPath.startsWith(`${userId}/`)) return null
  return decodeURIComponent(rawPath)
}

async function cleanupOldAvatarObjects(
  userId: string,
  keepPath: string | null,
  previousAvatarUrl?: string | null,
): Promise<void> {
  const supabase = getSupabaseClient()
  if (!supabase) return

  const toDelete = new Set<string>()
  const prevPath = extractAvatarObjectPath(previousAvatarUrl, userId)
  if (prevPath && prevPath !== keepPath) {
    toDelete.add(prevPath)
  }

  try {
    const { data: listed } = await supabase.storage
      .from(AVATAR_STORAGE_BUCKET)
      .list(userId, { limit: 50 })
    if (Array.isArray(listed)) {
      for (const entry of listed) {
        if (!entry.name) continue
        const fullPath = `${userId}/${entry.name}`
        if (fullPath !== keepPath) {
          toDelete.add(fullPath)
        }
      }
    }
  } catch {
    // Non-blocking cleanup
  }

  if (toDelete.size > 0) {
    await supabase.storage
      .from(AVATAR_STORAGE_BUCKET)
      .remove(Array.from(toDelete))
  }
}

/**
 * Verifies that a newly uploaded public avatar URL actually loads and decodes
 * in the browser (prevents reporting false success if bucket public-read or RLS blocks access).
 */
async function verifyPublicAvatarReadable(publicUrl: string): Promise<boolean> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') return true
  return await new Promise<boolean>((resolve) => {
    let settled = false
    const finish = (ok: boolean) => {
      if (settled) return
      settled = true
      window.clearTimeout(timer)
      resolve(ok)
    }
    const timer = window.setTimeout(() => finish(false), 8000)
    const img = new Image()
    img.onload = () => finish((img.naturalWidth || 0) > 0 && (img.naturalHeight || 0) > 0)
    img.onerror = () => finish(false)
    img.src = publicUrl
  })
}

/**
 * Persists `avatar_url` to `public.profiles` (keyed by `id = auth.uid()`),
 * verifying strictly that >= 1 row was updated via `.select('id, avatar_url').single()`
 * so silent 0-row updates are impossible.
 */
async function persistProfileAvatarUrl(
  userId: string,
  nextAvatarUrl: string | null,
): Promise<{ savedUrl: string | null; error?: string }> {
  const supabase = getSupabaseClient()
  if (!supabase) {
    return { savedUrl: null, error: 'Database service unavailable.' }
  }

  // 1. Primary path: SECURITY DEFINER RPC (validates folder, self-heals missing row, enforces ROW_COUNT >= 1)
  const { data: rpcData, error: rpcErr } = await supabase.rpc(
    'update_my_profile_avatar',
    { p_avatar_url: nextAvatarUrl },
  )

  let persistedByRpc = false
  if (!rpcErr && rpcData && typeof rpcData === 'object') {
    const rec = rpcData as Record<string, unknown>
    const updatedRows =
      typeof rec.updated_rows === 'number' ? rec.updated_rows : 0
    const returnedUrl =
      typeof rec.avatar_url === 'string' && rec.avatar_url.trim()
        ? rec.avatar_url.trim()
        : null
    if (rec.ok === true && updatedRows >= 1 && returnedUrl === nextAvatarUrl) {
      persistedByRpc = true
    }
  }

  // 2. Fallback / direct RLS update with `.select('id, avatar_url').single()` so 0-row updates ALWAYS error visibly
  if (!persistedByRpc) {
    const { data: updatedRow, error: directErr } = await supabase
      .from('profiles')
      .update({
        avatar_url: nextAvatarUrl,
        updated_at: new Date().toISOString(),
      } as never)
      .eq('id', userId)
      .select('id, avatar_url')
      .single()

    if (directErr || !updatedRow) {
      return {
        savedUrl: null,
        error:
          directErr?.message ||
          rpcErr?.message ||
          'Profile update affected 0 rows. Please sign out and sign in again, or contact support.',
      }
    }

    const rowRec = updatedRow as unknown as Record<string, unknown>
    const rowUrl =
      typeof rowRec.avatar_url === 'string' && rowRec.avatar_url.trim()
        ? rowRec.avatar_url.trim()
        : null
    if (rowUrl !== nextAvatarUrl) {
      return {
        savedUrl: null,
        error:
          'Profile photo did not persist to your profile record. Please retry.',
      }
    }
  }

  // 3. Final read-back verification against `public.profiles` (exact field read by UI)
  const { data: verifiedRow, error: verifyErr } = await supabase
    .from('profiles')
    .select('id, avatar_url')
    .eq('id', userId)
    .single()

  if (verifyErr || !verifiedRow) {
    return {
      savedUrl: null,
      error:
        verifyErr?.message ||
        'Could not verify saved profile photo in your profile record.',
    }
  }

  const verifiedUrl =
    typeof (verifiedRow as unknown as Record<string, unknown>).avatar_url ===
      'string' &&
    String((verifiedRow as unknown as Record<string, unknown>).avatar_url).trim()
      ? String(
          (verifiedRow as unknown as Record<string, unknown>).avatar_url,
        ).trim()
      : null

  if (verifiedUrl !== nextAvatarUrl) {
    return {
      savedUrl: null,
      error:
        'Profile photo save verification failed (0 rows persisted). Please try again.',
    }
  }

  return { savedUrl: verifiedUrl }
}

/**
 * Validates, strips EXIF via 400x400 Canvas re-encode, uploads to `avatars/<uid>/`,
 * persists `avatar_url` on the user's profile with strict non-zero row verification,
 * cleans up old avatar files, and broadcasts immediate UI refresh.
 */
export async function uploadMyProfileAvatar(
  file: File,
  previousAvatarUrl?: string | null,
): Promise<{ avatarUrl: string | null; error?: string }> {
  const validation = await validateAvatarFile(file)
  if (!validation.ok) {
    return { avatarUrl: null, error: validation.error }
  }

  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { avatarUrl: null, error: 'Sign in required to upload a profile photo.' }
  }

  const supabase = getSupabaseClient()
  if (!supabase) {
    return { avatarUrl: null, error: 'Storage service unavailable.' }
  }

  let processed: {
    blob: Blob
    contentType: 'image/webp' | 'image/jpeg'
    extension: 'webp' | 'jpg'
  }
  try {
    processed = await reencodeAvatarSquare400(file)
  } catch (err) {
    return {
      avatarUrl: null,
      error: err instanceof Error ? err.message : 'Unable to process image.',
    }
  }

  if (processed.blob.size > AVATAR_MAX_BYTES) {
    return {
      avatarUrl: null,
      error: 'Processed image still exceeds 2 MB. Please choose a smaller image.',
    }
  }

  const userId = session.user.id
  const objectPath = `${userId}/avatar-${Date.now()}.${processed.extension}`

  const { error: uploadErr } = await supabase.storage
    .from(AVATAR_STORAGE_BUCKET)
    .upload(objectPath, processed.blob, {
      contentType: processed.contentType,
      cacheControl: '3600',
      upsert: false,
    })

  if (uploadErr) {
    return {
      avatarUrl: null,
      error: uploadErr.message || 'Could not upload photo to avatar storage.',
    }
  }

  const { data: publicUrlData } = supabase.storage
    .from(AVATAR_STORAGE_BUCKET)
    .getPublicUrl(objectPath)
  const publicUrl = publicUrlData?.publicUrl
  if (!publicUrl) {
    await supabase.storage.from(AVATAR_STORAGE_BUCKET).remove([objectPath])
    return { avatarUrl: null, error: 'Could not generate public avatar URL.' }
  }

  const readable = await verifyPublicAvatarReadable(publicUrl)
  if (!readable) {
    await supabase.storage.from(AVATAR_STORAGE_BUCKET).remove([objectPath])
    return {
      avatarUrl: null,
      error:
        'Uploaded photo could not be loaded from public avatar storage. Please verify bucket public access and try again.',
    }
  }

  const persisted = await persistProfileAvatarUrl(userId, publicUrl)
  if (persisted.error || !persisted.savedUrl) {
    await supabase.storage.from(AVATAR_STORAGE_BUCKET).remove([objectPath])
    return {
      avatarUrl: null,
      error: persisted.error || 'Could not save avatar URL to your profile.',
    }
  }

  try {
    await cleanupOldAvatarObjects(userId, objectPath, previousAvatarUrl)
  } catch {
    // Never block successful upload if legacy object cleanup encounters a transient error
  }
  patchCachedProfileAvatar(persisted.savedUrl)
  notifyAvatarUpdated(persisted.savedUrl)
  return { avatarUrl: persisted.savedUrl }
}

/**
 * Removes the current user's profile avatar URL (verifying non-zero DB update)
 * and deletes their stored objects inside `avatars/<uid>/`.
 */
export async function removeMyProfileAvatar(
  previousAvatarUrl?: string | null,
): Promise<{ ok: boolean; error?: string }> {
  const session = await waitForAuthReady()
  if (!session || !isSupabaseConfigured()) {
    return { ok: false, error: 'Authentication required.' }
  }

  const userId = session.user.id
  const persisted = await persistProfileAvatarUrl(userId, null)
  if (persisted.error) {
    return { ok: false, error: persisted.error }
  }

  try {
    await cleanupOldAvatarObjects(userId, null, previousAvatarUrl)
  } catch {
    // Non-blocking storage cleanup
  }
  patchCachedProfileAvatar(null)
  notifyAvatarUpdated(null)
  return { ok: true }
}

/**
 * Batch resolves public avatar URLs for verified counterparty user IDs
 * (used in Followed Counterparties and unmasked verified listing cards).
 */
export async function resolveVerifiedCounterpartyAvatars(
  userIds: string[],
): Promise<Record<string, string>> {
  const uniqueIds = Array.from(
    new Set(
      userIds.filter((id) =>
        /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
          (id || '').trim(),
        ),
      ),
    ),
  ).slice(0, 100)

  if (uniqueIds.length === 0 || !isSupabaseConfigured()) return {}
  const supabase = getSupabaseClient()
  if (!supabase) return {}

  const { data, error } = await supabase.rpc(
    'resolve_verified_counterparty_avatars',
    { p_user_ids: uniqueIds },
  )
  if (error || !Array.isArray(data)) return {}

  const out: Record<string, string> = {}
  for (const row of data) {
    if (
      row &&
      typeof row.user_id === 'string' &&
      isSafeHttpAvatarUrl(row.avatar_url)
    ) {
      out[row.user_id] = row.avatar_url
    }
  }
  return out
}
