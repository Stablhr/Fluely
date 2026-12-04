import { describe, expect, it } from 'vitest'
import type { SocialPost } from '@/lib/kali/store/schema'
import { postMoment } from './planner-model'

type Target = { platform: string; enabled: boolean; status: string; publishedAt?: string }

const post = (status: string, platforms: Target[]) =>
  ({ id: 'p1', title: 'Launch', status, platforms, scheduledAt: '2026-12-05T09:00:00.000Z' }) as unknown as SocialPost

describe('postMoment', () => {
  it('lists every platform a posted post went out on', () => {
    const moment = postMoment(
      post('posted', [
        { platform: 'facebook', enabled: true, status: 'posted', publishedAt: '2026-12-05T09:00:05.000Z' },
        { platform: 'linkedin', enabled: true, status: 'posted', publishedAt: '2026-12-05T09:00:09.000Z' },
      ]),
    )
    expect(moment?.kind).toBe('posted')
    expect(moment?.postedOn).toEqual(['facebook', 'linkedin'])
  })

  it('leaves out failed and disabled platforms when only part went out', () => {
    const moment = postMoment(
      post('partially_published', [
        { platform: 'facebook', enabled: true, status: 'posted' },
        { platform: 'linkedin', enabled: true, status: 'failed' },
        { platform: 'tiktok', enabled: false, status: 'posted' },
      ]),
    )
    expect(moment?.kind).toBe('partial')
    expect(moment?.postedOn).toEqual(['facebook'])
  })

  it('reads a scheduled post as scheduled with nothing posted yet', () => {
    const moment = postMoment(post('scheduled', [{ platform: 'linkedin', enabled: true, status: 'scheduled' }]))
    expect(moment?.kind).toBe('scheduled')
    expect(moment?.postedOn).toEqual([])
  })
})
