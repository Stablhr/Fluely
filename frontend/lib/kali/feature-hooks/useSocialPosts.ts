'use client'

import { useState, useEffect, useCallback, useRef } from 'react'
import {
  socialPostsApi,
  publishingJobsApi,
  SCHEDULE_RESULT_EVENT,
  POST_OUTCOME_EVENT,
  REMINDER_DUE_EVENT,
  type PostOutcomeEventDetail,
  type ReminderDueEventDetail,
  type ScheduleResultEventDetail,
} from '@/lib/kali/api/social-posts'
import { loadSocialPosts, saveSocialPosts, socialPostsImportedKey } from '@/lib/kali/store/storage'
import { useCurrentUserId } from '@/lib/hooks/auth/useMeQuery'
import type { SocialPost, SocialPostPlatform, PublishingJob, Platform } from '@/lib/kali/store/schema'

type AnyRecord = Record<string, unknown>

const reportSchedule = (detail: ScheduleResultEventDetail) =>
  window.dispatchEvent(new CustomEvent(SCHEDULE_RESULT_EVENT, { detail }))
/** A save meant to schedule failed: listeners (planner, compose modal) wait on a result, so send one. */
const reportScheduleFailure = (postId: string, err: unknown) =>
  reportSchedule({ postId, ok: false, errors: [err instanceof Error ? err.message : 'Failed to schedule'] })

function toSocialPost(raw: AnyRecord): SocialPost {
  const id = (raw.id as string) ?? (raw._id as string) ?? ''
  const scheduledAt = raw.scheduledAt ? new Date(raw.scheduledAt as string).toISOString() : undefined
  const derivedDate = scheduledAt ? scheduledAt.slice(0, 10) : undefined
  const derivedTime = scheduledAt ? scheduledAt.slice(11, 16) : undefined
  return {
    ...(raw as unknown as SocialPost),
    id,
    scheduledDate: (raw.scheduledDate as string) ?? derivedDate,
    scheduledTime: (raw.scheduledTime as string) ?? derivedTime,
    scheduledAt,
  }
}

/**
 * Set once this browser's stored posts have been copied to the server. Before
 * posts were stored on the server they lived only in localStorage; after the
 * copy the server is the source of truth and localStorage is just a cache, so
 * the copy must not repeat (it would bring back posts a teammate deleted).
 */
function alreadyImported(userId: string): boolean {
  try {
    return window.localStorage.getItem(socialPostsImportedKey(userId)) === '1'
  } catch {
    return true
  }
}

/** Platform targets, media and analytics are edited locally, then saved together. */
const SYNC_DELAY_MS = 400

/**
 * React hook that manages social posts with API-first + localStorage fallback.
 * Provides the same interface as the store methods so StoreProvider can delegate to it.
 */
export function useSocialPosts() {
  const userId = useCurrentUserId()
  const [posts, setPosts] = useState<SocialPost[]>(() => loadSocialPosts(userId))
  const [loading, setLoading] = useState(true)
  const [isOnline, setIsOnline] = useState(true)
  const [jobs, setJobs] = useState<PublishingJob[]>([])
  const postsRef = useRef(posts)

  useEffect(() => {
    postsRef.current = posts
  }, [posts])

  // Load from API on mount, fallback to localStorage
  useEffect(() => {
    let cancelled = false
    async function load() {
      try {
        if (userId && !alreadyImported(userId)) {
          const local = loadSocialPosts(userId)
          if (local.length > 0) await socialPostsApi.importLocal(local)
          try {
            window.localStorage.setItem(socialPostsImportedKey(userId), '1')
          } catch {
            // ignore
          }
        }
        const data = await socialPostsApi.list()
        if (!cancelled) {
          setPosts(data.map((p) => toSocialPost(p as unknown as AnyRecord)))
          saveSocialPosts(data, userId)
          setIsOnline(true)
        }
      } catch {
        if (!cancelled) setIsOnline(false)
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    load()
    return () => { cancelled = true }
  }, [userId])

  // Debounced localStorage sync
  useEffect(() => {
    const timer = window.setTimeout(() => {
      try {
        saveSocialPosts(postsRef.current, userId)
      } catch {
        // ignore
      }
    }, 400)
    return () => window.clearTimeout(timer)
  }, [posts, userId])

  const mutate = useCallback((fn: (prev: SocialPost[]) => SocialPost[]) => {
    setPosts(fn)
  }, [])

  // Saves a post's targets, media and analytics shortly after local edits,
  // coalescing a burst of changes (toggling several platforms) into one write.
  const syncTimers = useRef(new Map<string, number>())
  const syncPost = useCallback((id: string) => {
    const timers = syncTimers.current
    window.clearTimeout(timers.get(id))
    timers.set(id, window.setTimeout(() => {
      timers.delete(id)
      const post = postsRef.current.find((p) => p.id === id)
      if (!post) return
      socialPostsApi
        .update(id, { platforms: post.platforms, media: post.media, analytics: post.analytics })
        .catch(() => setIsOnline(false))
    }, SYNC_DELAY_MS))
  }, [])

  /**
   * "Scheduled" is not a label the client can set: it means publishing jobs
   * are queued. Saving a post as Scheduled (creating it, editing it, a board
   * drag) queues it for its date and time, and the planner reports the outcome
   * through SCHEDULE_RESULT_EVENT.
   */
  const queueFromSave = useCallback(async (post: SocialPost, serverStatus: SocialPost['status']) => {
    const report = reportSchedule
    if (!post.scheduledDate) {
      mutate((prev) => prev.map((p) => (p.id === post.id ? { ...p, status: serverStatus } : p)))
      report({ postId: post.id, ok: false, errors: ['Pick a date to schedule this post'] })
      return
    }
    const result = await socialPostsApi.schedule(post.id, {
      scheduledDate: post.scheduledDate,
      scheduledTime: post.scheduledTime || undefined,
      timezone: post.timezone || Intl.DateTimeFormat().resolvedOptions().timeZone,
    })
    mutate((prev) => prev.map((p) => (p.id === post.id ? toSocialPost(result.post as unknown as AnyRecord) : p)))
    const errors = result.validation.filter((v) => !v.valid).flatMap((v) => v.errors)
    report({
      postId: post.id,
      ok: result.jobsCreated.length > 0 && errors.length === 0,
      errors,
      scheduledAt: result.jobsCreated.length > 0 ? result.scheduledAt : undefined,
    })
  }, [mutate])

  const addPost = useCallback(async (
    input: Omit<SocialPost, 'id' | 'createdAt' | 'updatedAt'> & { id?: string },
  ): Promise<SocialPost> => {
    const optimistic: SocialPost = {
      ...input,
      id: input.id ?? crypto.randomUUID(),
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    }
    mutate((prev) => [optimistic, ...prev])
    try {
      const created = await socialPostsApi.create(optimistic)
      if (optimistic.status === 'scheduled') {
        await queueFromSave(optimistic, created.status)
      } else {
        mutate((prev) => prev.map((p) => (p.id === optimistic.id ? toSocialPost(created as unknown as AnyRecord) : p)))
      }
      return created
    } catch (err) {
      if (optimistic.status === 'scheduled') reportScheduleFailure(optimistic.id, err)
      setIsOnline(false)
      return optimistic
    }
  }, [mutate, queueFromSave])

  const updatePost = useCallback(async (id: string, patch: Partial<SocialPost>) => {
    const before = postsRef.current.find((p) => p.id === id)
    mutate((prev) =>
      prev.map((p) => (p.id === id ? { ...p, ...patch, updatedAt: new Date().toISOString() } : p))
    )
    const wantsSchedule = patch.status === 'scheduled'
    const { status: _status, ...rest } = patch
    void _status
    try {
      const saved = await socialPostsApi.update(id, wantsSchedule ? rest : patch)
      if (wantsSchedule) await queueFromSave({ ...before, ...patch, id } as SocialPost, saved.status)
    } catch (err) {
      if (wantsSchedule) reportScheduleFailure(id, err)
      setIsOnline(false)
    }
  }, [mutate, queueFromSave])

  const deletePost = useCallback(async (id: string) => {
    mutate((p) => p.filter((x) => x.id !== id))
    try {
      await socialPostsApi.delete(id)
    } catch {
      setIsOnline(false)
    }
  }, [mutate])

  const removeMedia = useCallback((postId: string, mediaId: string) => {
    mutate((prev) =>
      prev.map((p) =>
        p.id === postId
          ? { ...p, media: p.media.filter((m) => m.id !== mediaId), updatedAt: new Date().toISOString() }
          : p
      )
    )
    syncPost(postId)
  }, [mutate, syncPost])

  const applyPost = useCallback((id: string, patch: Partial<SocialPost>, platform?: Platform, platformPatch?: Partial<SocialPostPlatform>) => {
    mutate((prev) =>
      prev.map((p) => {
        if (p.id !== id) return p
        let updated: SocialPost = { ...p, ...patch, updatedAt: new Date().toISOString() }
        if (platform && platformPatch) {
          updated = {
            ...updated,
            platforms: updated.platforms.map((pl) =>
              pl.platform === platform ? { ...pl, ...platformPatch } : pl,
            ),
          }
        }
        return updated
      })
    )
  }, [mutate])

  const refreshJobs = useCallback(async (postId?: string) => {
    try {
      if (postId) {
        const data = await publishingJobsApi.list({ socialPostId: postId })
        setJobs((prev) => [
          ...data,
          ...prev.filter((j) => j.socialPostId !== postId),
        ])
      } else {
        const data = await publishingJobsApi.list()
        setJobs(data)
      }
    } catch {
      // offline — ignore
    }
  }, [])

  const refreshPost = useCallback(async (postId: string): Promise<SocialPost | null> => {
    try {
      const fresh = await socialPostsApi.get(postId)
      mutate((prev) => prev.map((p) => (p.id === postId ? toSocialPost(fresh as unknown as AnyRecord) : p)))
      return fresh
    } catch {
      return null
    }
  }, [mutate])

  // Live status: a scheduled post turns into "Posted", "Failed" or "Your turn
  // to post" on its own. Posts with a platform still waiting for its time --
  // or publishing, or retrying -- are re-read from the server every 10s for
  // the first 15 minutes after they are due, then every minute, so a stuck
  // post never polls hot forever. Nothing is fetched while nothing is due.
  // Outcomes are worked out per platform, so a post that went out on
  // LinkedIn but waits for you on a personal profile still announces both.
  useEffect(() => {
    const WAITING = ['scheduled', 'publishing']
    let ticks = 0
    const timer = window.setInterval(() => {
      ticks += 1
      if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return
      const now = Date.now()
      for (const p of postsRef.current) {
        const waiting =
          p.status === 'publishing' || p.platforms.some((pl) => pl.enabled && WAITING.includes(pl.status))
        if (!waiting) continue
        const due = p.scheduledAt ? Date.parse(p.scheduledAt) : now
        if (due > now + 5_000) continue
        const overdueMs = now - due
        if (overdueMs > 15 * 60_000 && ticks % 6 !== 0) continue
        const before = new Map(p.platforms.map((pl) => [pl.platform, pl.status]))
        void refreshPost(p.id).then((fresh) => {
          if (!fresh) return
          const after = fresh as SocialPost
          const became = (status: SocialPost['platforms'][number]['status']) =>
            after.platforms.filter((pl) => pl.enabled && pl.status === status && before.get(pl.platform) !== status)

          const posted = became('posted')
          const failed = became('failed')
          if (posted.length > 0 || failed.length > 0) {
            const detail: PostOutcomeEventDetail = {
              postId: after.id,
              title: after.title,
              status: after.status,
              posted: posted.map((pl) => ({ platform: pl.platform, url: pl.publishedUrl, simulated: pl.dryRun })),
              failed: failed.map((pl) => ({ platform: pl.platform, error: pl.error })),
            }
            window.dispatchEvent(new CustomEvent(POST_OUTCOME_EVENT, { detail }))
            refreshJobs(after.id)
          }

          const yourTurn = became('reminder')
          if (yourTurn.length > 0) {
            const detail: ReminderDueEventDetail = {
              postId: after.id,
              title: after.title,
              caption: after.caption,
              platforms: yourTurn.map((pl) => pl.platform),
            }
            window.dispatchEvent(new CustomEvent(REMINDER_DUE_EVENT, { detail }))
          }
        })
      }
    }, 10_000)
    return () => window.clearInterval(timer)
  }, [refreshPost, refreshJobs])

  const cancelPost = useCallback(async (id: string, platform?: Platform): Promise<boolean> => {
    if (platform) {
      applyPost(id, {}, platform, { status: 'cancelled' })
    } else {
      applyPost(id, { status: 'cancelled' }, undefined, undefined)
    }
    try {
      const result = await socialPostsApi.cancel(id, platform ? { platform } : undefined)
      mutate((prev) => prev.map((p) => (p.id === id ? toSocialPost(result.post as unknown as AnyRecord) : p)))
      refreshJobs(id)
      return true
    } catch {
      setIsOnline(false)
      return false
    }
  }, [applyPost, mutate, refreshJobs])

  const retryPost = useCallback(async (id: string, platform?: Platform): Promise<boolean> => {
    if (platform) {
      applyPost(id, {}, platform, { status: 'scheduled', retryCount: 0, error: undefined })
    }
    try {
      const result = await socialPostsApi.retry(id, platform ? { platform } : undefined)
      mutate((prev) => prev.map((p) => (p.id === id ? toSocialPost(result.post as unknown as AnyRecord) : p)))
      refreshJobs(id)
      return true
    } catch {
      setIsOnline(false)
      return false
    }
  }, [applyPost, mutate, refreshJobs])

  return {
    posts,
    loading,
    isOnline,
    addPost,
    updatePost,
    deletePost,
    removeMedia,
    jobs,
    refreshJobs,
    refreshPost,
    cancelPost,
    retryPost,
  }
}
