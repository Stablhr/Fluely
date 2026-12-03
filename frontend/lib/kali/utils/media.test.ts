import { describe, expect, it } from 'vitest'
import { videoPoster } from './media'

describe('videoPoster', () => {
  it('turns a Cloudinary video into a first-frame jpg', () => {
    expect(videoPoster('https://res.cloudinary.com/demo/video/upload/v123/fluely/cards/clip.mp4')).toBe(
      'https://res.cloudinary.com/demo/video/upload/so_0,q_auto,w_960/v123/fluely/cards/clip.jpg',
    )
  })

  it('drops a query string and handles other extensions', () => {
    expect(videoPoster('https://res.cloudinary.com/demo/video/upload/v1/a/b.MOV?x=1')).toBe(
      'https://res.cloudinary.com/demo/video/upload/so_0,q_auto,w_960/v1/a/b.jpg',
    )
  })

  it('returns null for non-Cloudinary or image URLs', () => {
    expect(videoPoster('blob:http://localhost/123')).toBeNull()
    expect(videoPoster('https://res.cloudinary.com/demo/image/upload/v1/a.png')).toBeNull()
  })
})
