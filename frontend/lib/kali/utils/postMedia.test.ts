import { describe, expect, it } from 'vitest'
import { moveItem, postMediaProblem } from './postMedia'

const file = (name: string, type: string, mb: number) => ({ name, type, size: mb * 1024 * 1024 }) as File

describe('postMediaProblem', () => {
  it('accepts images and videos, also when the browser gives no type', () => {
    expect(postMediaProblem(file('a.png', 'image/png', 9))).toBeNull()
    expect(postMediaProblem(file('a.mov', '', 90))).toBeNull()
    expect(postMediaProblem(file('a.mov', 'application/octet-stream', 90))).toBeNull()
  })

  it('refuses other files and files over the limit before uploading', () => {
    expect(postMediaProblem(file('a.mp3', 'audio/mpeg', 1))).toMatch(/not an image or a video/)
    expect(postMediaProblem(file('a.png', 'image/png', 11))).toMatch(/up to 10 MB/)
    expect(postMediaProblem(file('a.mp4', 'video/mp4', 101))).toMatch(/up to 100 MB/)
  })
})

describe('moveItem', () => {
  it('moves a slide and stops at the ends', () => {
    expect(moveItem(['a', 'b', 'c'], 1, -1)).toEqual(['b', 'a', 'c'])
    expect(moveItem(['a', 'b'], 0, -1)).toEqual(['a', 'b'])
    expect(moveItem(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
  })
})
