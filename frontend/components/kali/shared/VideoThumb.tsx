'use client'

import { Play } from 'lucide-react'
import { videoPoster } from '@/lib/kali/utils/media'

/**
 * A still preview of a video: Cloudinary's first-frame JPEG when available,
 * otherwise the video itself seeked just past 0 so the browser paints a frame.
 */
export default function VideoThumb({
  url,
  className = '',
  showPlay = true,
  playSize = 16,
}: {
  url: string
  className?: string
  showPlay?: boolean
  playSize?: number
}) {
  const poster = videoPoster(url)
  return (
    <span className={`relative block overflow-hidden bg-black ${className}`}>
      {poster ? (
        <img src={poster} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        <video
          src={`${url}#t=0.1`}
          className="h-full w-full object-cover"
          muted
          playsInline
          preload="metadata"
          draggable={false}
        />
      )}
      {showPlay && (
        <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
          <span className="flex items-center justify-center rounded-full bg-black/55 p-1.5 text-white shadow-subtle">
            <Play size={playSize} fill="currentColor" />
          </span>
        </span>
      )}
    </span>
  )
}
