'use client'

import { videoPoster } from '@/lib/kali/utils/media'

/**
 * A video that plays where it sits: centered, letterboxed on black, with the
 * browser's own controls. Same frame as a description video embed.
 */
export default function InlineVideo({
  url,
  label,
  className = 'mx-auto max-w-[560px] rounded-2xl aspect-video',
}: {
  url: string
  label: string
  className?: string
}) {
  return (
    <div className={`overflow-hidden border border-border bg-black ${className}`}>
      <video
        src={url}
        poster={videoPoster(url) ?? undefined}
        controls
        playsInline
        preload="metadata"
        aria-label={label}
        className="h-full w-full object-contain"
      />
    </div>
  )
}
