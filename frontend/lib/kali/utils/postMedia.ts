import { mimeTypeFor, uploadMediaFile } from '@/lib/api/mediaApi'
import type { Platform, SocialMediaAttachment } from '@/lib/kali/store/schema'

/** No platform takes audio files. */
export const POST_MEDIA_ACCEPT = 'image/*,video/*,.mov,.heic'

// shortcut: Cloudinary's free-plan file limits; raise them when the plan changes.
const MAX_IMAGE_MB = 10
const MAX_VIDEO_MB = 100

/** Why a file cannot be used in a post, or null when it can. */
export function postMediaProblem(file: File): string | null {
  const mime = mimeTypeFor(file)
  const video = mime.startsWith('video/')
  if (!video && !mime.startsWith('image/')) return `"${file.name}" is not an image or a video.`
  const limit = video ? MAX_VIDEO_MB : MAX_IMAGE_MB
  return file.size > limit * 1024 * 1024
    ? `"${file.name}" is too big. ${video ? 'Videos' : 'Images'} can be up to ${limit} MB.`
    : null
}

export async function uploadPostMedia(
  file: File,
  onProgress: (percent: number) => void,
): Promise<SocialMediaAttachment> {
  const uploaded = await uploadMediaFile(file, {}, onProgress)
  return {
    id: uploaded.id,
    type: mimeTypeFor(file).startsWith('video/') ? 'video' : 'image',
    name: file.name,
    dataUrl: uploaded.url,
    storageUrl: uploaded.url,
    mediaId: uploaded.id,
    mimeType: uploaded.mimeType,
    size: uploaded.sizeBytes,
    duration: uploaded.duration,
    platformCompat: ['youtube', 'facebook', 'tiktok', 'instagram', 'linkedin'] satisfies Platform[],
  }
}

/** Swaps an item with its neighbour; the order here is the order of the slides. */
export function moveItem<T>(items: T[], index: number, by: -1 | 1): T[] {
  const target = index + by
  if (target < 0 || target >= items.length) return items
  const next = [...items]
  ;[next[index], next[target]] = [next[target], next[index]]
  return next
}
