import { describe, expect, it, vi } from 'vitest'

vi.mock('@/lib/api/httpClient', () => ({
  httpClient: {
    get: vi.fn(async () => ({
      data: {
        post: {
          id: 'p1',
          media: [
            { id: 'm1', type: 'image', name: 'photo.jpeg', storageUrl: 'https://res.cloudinary.com/demo/image/upload/photo.jpg' },
          ],
        },
      },
    })),
  },
}))

import { socialPostsApi } from './social-posts'

describe('socialPostsApi', () => {
  it('gives media from the server a displayable url', async () => {
    // The server never stores dataUrl; renderers read it, so a missing one showed a broken image.
    const post = await socialPostsApi.get('p1')
    expect(post.media[0].dataUrl).toBe('https://res.cloudinary.com/demo/image/upload/photo.jpg')
  })
})
