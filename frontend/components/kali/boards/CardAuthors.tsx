'use client'

import type { CSSProperties } from 'react'
import { YOU_ID, type Card } from '@/lib/kali/store/schema'
import { useStore } from '@/lib/kali/store/useStore'
import { formatDateTime } from '@/lib/kali/utils/dates'

/** "Made by Ana · Edited by Ben". Nothing on boards that live only in this browser. */
export default function CardAuthors({ card, className, style }: { card: Card; className: string; style?: CSSProperties }) {
  const { getBoardMembers, currentUserId } = useStore()
  if (!card.createdBy && !card.lastEditedBy) return null
  const members = getBoardMembers(card.boardId)
  const nameOf = (id: string) =>
    members.find((m) => m.id === (id === currentUserId ? YOU_ID : id))?.name ??
    (id === currentUserId ? 'You' : 'a former member')
  const text = [
    card.createdBy && `Made by ${nameOf(card.createdBy)}`,
    card.lastEditedBy && `Edited by ${nameOf(card.lastEditedBy)}`,
  ]
    .filter(Boolean)
    .join(' · ')
  return (
    <p className={className} style={style} title={card.lastEditedAt ? `${text}, ${formatDateTime(card.lastEditedAt)}` : text}>
      {text}
    </p>
  )
}
