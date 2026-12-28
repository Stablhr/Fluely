'use client'

import { useRef, useState } from 'react'
import { ChevronLeft, ChevronRight, Library, Plus, X } from 'lucide-react'
import type { SocialMediaAttachment } from '@/lib/kali/store/schema'
import { deleteMedia } from '@/lib/api/mediaApi'
import { getFriendlyErrorMessage } from '@/lib/api/getFriendlyErrorMessage'
import { useMediaLibrary } from '@/lib/kali/feature-hooks/useMediaLibrary'
import { moveItem, POST_MEDIA_ACCEPT, postMediaProblem, uploadPostMedia } from '@/lib/kali/utils/postMedia'
import VideoThumb from '../shared/VideoThumb'

const ICON_BUTTON =
  'rounded bg-black/70 p-0.5 text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white'

/** The images and videos of a post, in the order they will be shown. Used by both post editors. */
export default function PostMediaField({
  media,
  onChange,
  uploading,
  onUploadingChange,
  onSaveToLibrary,
}: {
  media: SocialMediaAttachment[]
  onChange: (update: (previous: SocialMediaAttachment[]) => SocialMediaAttachment[]) => void
  uploading: boolean
  onUploadingChange: (uploading: boolean) => void
  onSaveToLibrary?: (item: SocialMediaAttachment) => void
}) {
  const [percent, setPercent] = useState(0)
  const [errors, setErrors] = useState<string[]>([])
  const { items: library } = useMediaLibrary()
  /** Uploaded in this window, so nothing else can be using them yet. */
  const uploadedHere = useRef(new Set<string>())

  const upload = async (picked: File[]) => {
    const problems = picked.map(postMediaProblem)
    const files = picked.filter((_, i) => !problems[i])
    setErrors(problems.filter((p) => p !== null))
    if (files.length === 0) return
    const progress = files.map(() => 0)
    setPercent(0)
    onUploadingChange(true)
    const results = await Promise.all(
      files.map(async (file, i) => {
        try {
          return await uploadPostMedia(file, (value) => {
            progress[i] = value
            setPercent(Math.round(progress.reduce((sum, p) => sum + p, 0) / progress.length))
          })
        } catch (error) {
          setErrors((prev) => [...prev, getFriendlyErrorMessage(error, `Could not upload "${file.name}".`)])
          return null
        }
      }),
    )
    const added = results.filter((item) => item !== null)
    added.forEach((item) => uploadedHere.current.add(item.id))
    onChange((prev) => [...prev, ...added])
    onUploadingChange(false)
  }

  const remove = (item: SocialMediaAttachment) => {
    onChange((prev) => prev.filter((m) => m.id !== item.id))
    // A file from a saved post or the library may still be used elsewhere, so only
    // a fresh upload is deleted. The server also refuses while a post uses it.
    const inLibrary = library.some((entry) => entry.dataUrl === item.dataUrl)
    if (item.mediaId && uploadedHere.current.has(item.id) && !inLibrary) {
      void deleteMedia(item.mediaId).catch(() => undefined)
    }
  }

  return (
    <div>
      {media.length > 0 && (
        <ul className="mt-2 grid grid-cols-3 gap-2 sm:grid-cols-4">
          {media.map((item, index) => (
            <li
              key={item.id}
              className="relative aspect-square overflow-hidden rounded-md border border-border bg-surface-alt"
            >
              {item.type === 'video' ? (
                <VideoThumb url={item.dataUrl} className="h-full w-full" />
              ) : (
                <img src={item.dataUrl} alt={item.name} className="h-full w-full object-cover" loading="lazy" />
              )}
              <div className="absolute right-1 top-1 flex gap-1">
                {onSaveToLibrary && (
                  <button
                    type="button"
                    onClick={() => onSaveToLibrary(item)}
                    aria-label={`Save ${item.name} to library`}
                    className={ICON_BUTTON}
                  >
                    <Library size={12} />
                  </button>
                )}
                <button type="button" onClick={() => remove(item)} aria-label={`Remove ${item.name}`} className={ICON_BUTTON}>
                  <X size={12} />
                </button>
              </div>
              {media.length > 1 && (
                <div className="absolute inset-x-1 bottom-1 flex items-center justify-between">
                  <button
                    type="button"
                    onClick={() => onChange((prev) => moveItem(prev, index, -1))}
                    disabled={index === 0}
                    aria-label={`Move ${item.name} earlier`}
                    className={`${ICON_BUTTON} disabled:opacity-30`}
                  >
                    <ChevronLeft size={12} />
                  </button>
                  <span className="rounded bg-black/70 px-1.5 text-[10px] font-semibold text-white">{index + 1}</span>
                  <button
                    type="button"
                    onClick={() => onChange((prev) => moveItem(prev, index, 1))}
                    disabled={index === media.length - 1}
                    aria-label={`Move ${item.name} later`}
                    className={`${ICON_BUTTON} disabled:opacity-30`}
                  >
                    <ChevronRight size={12} />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
      <label
        className={`mt-2 flex items-center justify-center gap-1.5 rounded-md border border-dashed border-border-strong py-2.5 text-[12px] font-medium text-text-secondary transition-colors duration-150 focus-within:border-primary ${
          uploading ? 'cursor-wait' : 'cursor-pointer hover:bg-surface-alt hover:text-text-primary'
        }`}
      >
        {!uploading && <Plus size={14} />}
        <span aria-live="polite">{uploading ? `Uploading ${percent}%` : 'Add images or a video'}</span>
        <input
          type="file"
          accept={POST_MEDIA_ACCEPT}
          multiple
          disabled={uploading}
          className="sr-only"
          aria-label="Upload images or a video"
          onChange={(e) => {
            void upload(Array.from(e.target.files ?? []))
            e.target.value = ''
          }}
        />
      </label>
      {errors.length > 0 && (
        <div role="alert" className="mt-2 rounded-md bg-danger-subtle px-2.5 py-1.5 text-[12px] font-medium text-danger-text">
          {errors.map((error) => (
            <p key={error}>{error}</p>
          ))}
        </div>
      )}
    </div>
  )
}
