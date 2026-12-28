'use client'

import { useEffect, useState } from 'react'
import { ListChecks } from 'lucide-react'
import type { Card } from '@/lib/kali/store/schema'
import { fetchBoardActivity } from '@/lib/kali/api/boards'
import { useStore } from '@/lib/kali/store/useStore'
import { formatDateTime } from '@/lib/kali/utils/dates'
import SectionLabel from '../shared/SectionLabel'
import RichText from '../shared/RichText'
import { activityPhrase } from '../boards/BoardActivityPanel'

/**
 * Who did what on this card, from the server's log. This browser's own list is
 * shown until that arrives, and for boards that live only in this browser.
 */
export default function CardActivity({ card }: { card: Card }) {
  const { data } = useStore()
  const [log, setLog] = useState<{ id: string; text: string; createdAt: string }[] | null>(null)
  const onServer = Boolean(data.boards[card.boardId]?.ownerId)
  const lists = data.lists

  useEffect(() => {
    if (!onServer) return
    let cancelled = false
    fetchBoardActivity(card.boardId, 1, 50, card.id)
      .then((entries) => {
        if (cancelled) return
        setLog(entries.map((e) => ({ id: e.id, text: activityPhrase(e, lists), createdAt: e.createdAt })))
      })
      .catch(() => undefined)
    return () => {
      cancelled = true
    }
    // Read again after each saved edit, not on every change to some list.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onServer, card.boardId, card.id, card.lastEditedAt, card.listId, card.comments.length])

  const items = log ?? card.activity
  return (
    <section>
      <SectionLabel icon={<ListChecks size={14} />}>Activity</SectionLabel>
      {items.length === 0 ? (
        <p className="mt-2 text-xs text-text-muted">No activity yet.</p>
      ) : (
        <ul className="mt-2 space-y-1">
          {items.map((item) => (
            <li key={item.id} className="flex flex-wrap items-baseline gap-x-2">
              {log ? (
                <span className="min-w-0 break-words text-sm text-text-primary">{item.text}</span>
              ) : (
                <RichText as="span" text={item.text} embeds={false} className="min-w-0 text-sm text-text-primary" />
              )}
              <span className="font-mono text-[10.5px] text-text-muted">
                {formatDateTime(item.createdAt)}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  )
}
