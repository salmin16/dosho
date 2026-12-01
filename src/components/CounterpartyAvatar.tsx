'use client'

import { memo, useEffect, useState } from 'react'
import { getInitialsMonogram, isSafeHttpAvatarUrl } from '../lib/avatarUpload'

export interface CounterpartyAvatarProps {
  src?: string | null
  name?: string | null
  /** 'lg' renders exact 72x72px editorial frame */
  size?: 'xs' | 'sm' | 'md' | 'lg'
  className?: string
  alt?: string
}

const SIZE_CLASSES: Record<NonNullable<CounterpartyAvatarProps['size']>, string> = {
  xs: 'h-7 w-7 rounded-lg text-[10px]',
  sm: 'h-9 w-9 rounded-xl text-xs',
  md: 'h-11 w-11 rounded-xl text-sm',
  lg: 'h-[72px] w-[72px] rounded-2xl text-xl',
}

/**
 * Classic warm parchment Profile Picture / Company Logo frame.
 * - 1px solid #DDD4C4 hairline border, warm #F3EFE6 initials monogram fallback when empty.
 * - Strictly isolated from background live market/FX ticks (`React.memo`).
 */
const CounterpartyAvatar = memo(function CounterpartyAvatar({
  src,
  name,
  size = 'lg',
  className = '',
  alt,
}: CounterpartyAvatarProps) {
  const [imgFailed, setImgFailed] = useState(false)

  useEffect(() => {
    setImgFailed(false)
  }, [src])

  const safeSrc = isSafeHttpAvatarUrl(src) && !imgFailed ? src : null
  const initials = getInitialsMonogram(name)

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden border border-[#DDD4C4] bg-[#F3EFE6] font-display font-medium tracking-tight text-[#1C1917] select-none ${SIZE_CLASSES[size]} ${className}`}
      aria-label={alt || (name ? `${name} avatar` : 'Profile avatar')}
    >
      {safeSrc ? (
        <img
          key={safeSrc}
          src={safeSrc}
          alt={alt || (name ? `${name} logo` : 'Profile photo')}
          loading={size === 'lg' ? 'eager' : 'lazy'}
          decoding="async"
          onError={() => setImgFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <span aria-hidden="true" className="text-[#B85D19]">
          {initials}
        </span>
      )}
    </span>
  )
})

export default CounterpartyAvatar
