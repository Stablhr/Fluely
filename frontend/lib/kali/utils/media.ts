/**
 * A still frame for a Cloudinary video: the first frame as a JPEG, sized for
 * thumbnails. Returns null for anything that is not a Cloudinary video URL.
 */
export function videoPoster(url: string): string | null {
  const marker = '/video/upload/'
  const i = url.indexOf(marker)
  if (i === -1 || !url.includes('res.cloudinary.com')) return null
  const head = url.slice(0, i + marker.length)
  const tail = url.slice(i + marker.length).split(/[?#]/)[0]
  return `${head}so_0,q_auto,w_960/${tail.replace(/\.[a-z0-9]+$/i, '')}.jpg`
}
