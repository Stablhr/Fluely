'use client'

import { useEffect, useState } from 'react'
import { AlertTriangle, BellRing, CalendarClock, ChevronLeft, ChevronRight, Loader2, X } from 'lucide-react'
import type { SocialPost } from '@/lib/kali/store/schema'
import { PLATFORM_COLORS } from '@/lib/kali/store/schema'
import { socialPostsApi, type PostPreviewItem } from '@/lib/kali/api/social-posts'
import { getFriendlyErrorMessage } from '@/lib/api/getFriendlyErrorMessage'
import { videoPoster } from '@/lib/kali/utils/media'
import { platformLabel } from '../content-planner/planner-model'
import Avatar from '../shared/Avatar'
import Button from '../shared/Button'
import Modal from '../shared/Modal'
import PlatformIcon from './PlatformIcon'

type PreviewMedia = PostPreviewItem['media'][number]

function MediaView({ item, className, onRatio }: { item: PreviewMedia; className: string; onRatio?: (ratio: number) => void }) {
  if (item.type === 'video') {
    return (
      <video
        src={item.url}
        poster={videoPoster(item.url) ?? undefined}
        controls
        playsInline
        preload="metadata"
        aria-label={item.name}
        className={className}
        onLoadedMetadata={(e) => onRatio?.(e.currentTarget.videoWidth / e.currentTarget.videoHeight)}
      />
    )
  }
  return (
    <img
      src={item.url}
      alt={item.name}
      className={className}
      onLoad={(e) => onRatio?.(e.currentTarget.naturalWidth / e.currentTarget.naturalHeight)}
    />
  )
}

/** Instagram and TikTok: one slide at a time. Instagram crops every slide to the first one's shape. */
function Slides({ media, tall }: { media: PreviewMedia[]; tall: boolean }) {
  const [index, setIndex] = useState(0)
  const [ratio, setRatio] = useState(1)
  const item = media[index]
  return (
    <div
      className={`relative overflow-hidden bg-black ${tall ? 'mx-auto max-w-[260px]' : ''}`}
      style={{ aspectRatio: tall ? 9 / 16 : ratio || 1 }}
    >
      <MediaView
        key={item.url}
        item={item}
        className={`h-full w-full ${tall || item.type === 'video' ? 'object-contain' : 'object-cover'}`}
        onRatio={index === 0 ? setRatio : undefined}
      />
      {media.length > 1 && (
        <>
          <span className="absolute right-2 top-2 rounded-full bg-black/65 px-2 py-0.5 text-[11px] font-semibold text-white">
            {index + 1}/{media.length}
          </span>
          {index > 0 && (
            <button
              type="button"
              onClick={() => setIndex(index - 1)}
              aria-label="Previous slide"
              className="absolute left-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-1.5 text-white"
            >
              <ChevronLeft size={16} />
            </button>
          )}
          {index < media.length - 1 && (
            <button
              type="button"
              onClick={() => setIndex(index + 1)}
              aria-label="Next slide"
              className="absolute right-2 top-1/2 -translate-y-1/2 rounded-full bg-black/65 p-1.5 text-white"
            >
              <ChevronRight size={16} />
            </button>
          )}
        </>
      )}
    </div>
  )
}

/** Facebook and LinkedIn show several photos side by side. */
function Collage({ media }: { media: PreviewMedia[] }) {
  if (media.length === 1) return <MediaView item={media[0]} className="max-h-[420px] w-full bg-black object-contain" />
  const extra = media.length - 4
  return (
    <div className="grid grid-cols-2 gap-0.5">
      {media.slice(0, 4).map((item, index) => (
        <div
          key={`${item.url}-${index}`}
          className={`relative aspect-square overflow-hidden bg-black ${media.length === 3 && index === 0 ? 'col-span-2 aspect-video' : ''}`}
        >
          <MediaView item={item} className="h-full w-full object-cover" />
          {index === 3 && extra > 0 && (
            <span className="absolute inset-0 flex items-center justify-center bg-black/55 text-xl font-semibold text-white">
              +{extra}
            </span>
          )}
        </div>
      ))}
    </div>
  )
}

function PlatformPost({ preview, title, when }: { preview: PostPreviewItem; title: string; when: string | null }) {
  const { platform, media, text } = preview
  const swipes = platform === 'instagram' || platform === 'tiktok'
  const name = preview.accountName ?? platformLabel(platform)
  const caption = text && <p className="whitespace-pre-wrap break-words px-3 py-2.5 text-[13px] text-text-primary">{text}</p>
  const files =
    media.length > 0 && (swipes ? <Slides media={media} tall={platform === 'tiktok'} /> : <Collage media={media} />)
  return (
    <article aria-label={`${platformLabel(platform)} preview`} className="overflow-hidden rounded-lg border border-border bg-surface">
      <header className="flex items-center gap-2.5 px-3 py-2.5">
        <Avatar name={name} src={preview.profileImageUrl ?? null} color={PLATFORM_COLORS[platform]} size={32} />
        <div className="min-w-0">
          <p className="truncate text-[13px] font-semibold text-text-primary">{name}</p>
          <p className="flex items-center gap-1 text-[11px] text-text-muted">
            <PlatformIcon platform={platform} size={10} />
            {when ?? 'No date yet'}
          </p>
        </div>
      </header>
      {swipes || platform === 'youtube' ? (
        <>
          {files}
          {platform === 'youtube' && <p className="px-3 pt-2.5 text-[14px] font-semibold text-text-primary">{title}</p>}
          {caption}
        </>
      ) : (
        <>
          {caption}
          {files}
        </>
      )}
    </article>
  )
}

/**
 * The post as each platform will show it, with the exact text and files that
 * will be sent and anything that would stop it. Shown before scheduling.
 */
export default function PostPreview({
  post,
  when,
  confirmLabel = 'Schedule',
  onConfirm,
  onClose,
}: {
  post: Pick<SocialPost, 'title' | 'caption' | 'platforms' | 'media'>
  /** The chosen date and time in words, or null when there is none yet. */
  when: string | null
  confirmLabel?: string
  /** Left out when only looking. */
  onConfirm?: () => void
  onClose: () => void
}) {
  const [previews, setPreviews] = useState<PostPreviewItem[] | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [selected, setSelected] = useState(0)

  useEffect(() => {
    let cancelled = false
    socialPostsApi
      .preview(post)
      .then((rows) => !cancelled && setPreviews(rows))
      .catch((e) => !cancelled && setError(getFriendlyErrorMessage(e, 'Could not load the preview. Try again.')))
    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the post cannot change while its preview is open
  }, [])

  const current = previews?.[selected]
  const ready = previews?.filter((p) => p.errors.length === 0) ?? []
  const blocked = previews?.filter((p) => p.errors.length > 0) ?? []

  return (
    <Modal open onClose={onClose} className="max-h-[820px] max-w-lg">
      <div className="flex shrink-0 items-center justify-between border-b border-border px-4 py-3">
        <h2 className="text-[15px] font-semibold text-text-primary">Preview</h2>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close preview"
          className="rounded-md p-1 text-text-muted hover:bg-surface-alt hover:text-text-primary"
        >
          <X size={16} />
        </button>
      </div>

      {previews && previews.length > 1 && (
        <div role="tablist" aria-label="Platform" className="flex shrink-0 gap-1 overflow-x-auto border-b border-border px-3 py-2">
          {previews.map((p, index) => (
            <button
              key={p.platform}
              type="button"
              role="tab"
              aria-selected={index === selected}
              onClick={() => setSelected(index)}
              className={`inline-flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-[12px] font-semibold ${
                index === selected ? 'bg-primary-subtle text-primary-text' : 'text-text-secondary hover:bg-surface-alt'
              }`}
            >
              <PlatformIcon platform={p.platform} size={12} />
              {platformLabel(p.platform)}
              {p.errors.length > 0 && <AlertTriangle size={12} className="text-danger-text" aria-label="Has a problem" />}
            </button>
          ))}
        </div>
      )}

      <div className="scroll-slim min-h-0 flex-1 space-y-3 overflow-y-auto bg-surface-alt p-4">
        {error ? (
          <p role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-[13px] text-danger-text">{error}</p>
        ) : !current ? (
          <p className="flex items-center justify-center gap-2 py-16 text-[13px] text-text-muted">
            {previews ? 'Pick at least one platform to see a preview.' : <><Loader2 size={14} className="animate-spin" /> Preparing the preview…</>}
          </p>
        ) : (
          <>
            {current.errors.length > 0 && (
              <div role="alert" className="rounded-md bg-danger-subtle px-3 py-2 text-[13px] text-danger-text">
                {current.errors.map((message) => (
                  <p key={message}>{message}</p>
                ))}
              </div>
            )}
            {current.reminder && (
              <p className="flex items-start gap-2 rounded-md bg-warning-subtle px-3 py-2 text-[13px] text-warning-text">
                <BellRing size={14} className="mt-0.5 shrink-0" />
                This is a reminder account: Fluely reminds you at the time and you post it yourself.
              </p>
            )}
            {current.simulated && (
              <p className="rounded-md bg-warning-subtle px-3 py-2 text-[13px] text-warning-text">
                {platformLabel(current.platform)} is in test mode: this post is only simulated and will not appear there.
              </p>
            )}
            <PlatformPost key={current.platform} preview={current} title={post.title} when={when} />
            <p className="text-[11px] text-text-muted">The text and files are the ones that will be sent. {platformLabel(current.platform)}&apos;s own layout can differ a little.</p>
          </>
        )}
      </div>

      <div className="flex shrink-0 items-center gap-2 border-t border-border px-4 py-3">
        {onConfirm && ready.length > 0 && blocked.length > 0 && (
          <p className="min-w-0 flex-1 text-[12px] text-text-secondary">
            Will not go to {blocked.map((p) => platformLabel(p.platform)).join(' or ')} until the problem is fixed.
          </p>
        )}
        <div className="ml-auto flex shrink-0 gap-2">
          <Button variant="ghost" size="sm" onClick={onClose}>Back to editing</Button>
          {onConfirm && (
            <Button variant="primary" size="sm" onClick={onConfirm} disabled={ready.length === 0}>
              <CalendarClock size={13} />
              {confirmLabel}
            </Button>
          )}
        </div>
      </div>
    </Modal>
  )
}
