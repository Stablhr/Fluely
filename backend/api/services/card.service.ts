import {Types} from 'mongoose';
import {cardRepository} from '../repositories/card.repository';
import {listRepository} from '../repositories/list.repository';
import {mediaRepository} from '../repositories/media.repository';
import {destroyMediaAssets} from './media.service';
import {BoardDocument} from '../models/Board.model';
import {CardComment, CardCoverSize, CardDocument} from '../models/Card.model';
import {canWrite} from './boardAccess.service';
import {bumpBoardRevision} from './boardRevision';
import {activityService} from './activity.service';
import {activityLogRepository} from '../repositories/activityLog.repository';
import {
  POSITION_GAP,
  positionAtEnd,
  positionBetween,
  needsRespace
} from '../utils/position';
import {boardMemberService} from './boardMember.service';
import {notificationService} from './notification.service';
import {mentionRepository} from '../repositories/mention.repository';
import {notificationRepository} from '../repositories/notification.repository';
import {withProductTransaction, ProductSession} from '../utils/transaction';
import {ActivityActionType, BoardAccessLevel, MAX_COMMENT_REACTION_EMOJIS} from '../constants/product';
import {Actor} from '../utils/actor';
import {ApiError} from '../utils/error';
import {ErrorCodes} from '../constants/errorCodes';

type CardInput = {
  title?: string;
  desc?: string;
  comments?: {
    id: string;
    authorId?: string | null;
    parentId?: string | null;
    text: string;
    /** Accepted from older clients and ignored; see the reactions endpoint. */
    reactions?: unknown;
    createdAt?: string;
  }[];
  coverMediaId?: string | null;
  coverSize?: CardCoverSize;
  labelIds?: string[];
  memberIds?: string[];
  dueDate?: string | null;
  startDate?: string | null;
  location?: string | null;
  watching?: boolean;
  mediaIds?: string[];
  archived?: boolean;
  done?: boolean;
  expectedRevision?: number;
};

type CreateCardInput = Omit<CardInput, 'title' | 'expectedRevision'> & {
  listId: string;
  title: string;
  expectedRevision?: number;
};

type MoveCardInput = {
  listId: string;
  beforeId?: string;
  afterId?: string;
  index?: number;
  cardOrder?: string[];
  /** Place the card at the end of the target list. */
  appendToEnd?: boolean;
  expectedRevision?: number;
};

/*
 * Writes to a single card do not check the board's revision. It counts every
 * change on the board, so on a busy one nearly every edit looked stale and was
 * dropped, although it touched a card nobody else was editing. Writes that
 * replace a whole order still check it.
 */

/** Returns the list's cards in display order, backfilling positions if needed. */
async function orderedCardsForList(
  boardId: Types.ObjectId,
  listId: Types.ObjectId,
  session: ProductSession,
  listDoc?: {cardOrder?: Types.ObjectId[]}
): Promise<CardDocument[]> {
  const list = listDoc ?? (await listRepository.findByIdForBoard(listId.toString(), boardId, session));
  const cards = (await cardRepository.listOrderedForList(listId, boardId, session)) ?? [];
  if (cards.every(card => typeof card.position === 'number')) {
    return cards;
  }

  // Legacy cards without a position: space them out from the stored order
  // (or, failing that, creation order) so the next read is positioned.
  const ids = list
    ? (list.cardOrder ?? []).map(id => id.toString()).filter(id => cards.some(card => card._id.toString() === id))
    : [];
  for (const card of cards) {
    if (!ids.includes(card._id.toString())) ids.push(card._id.toString());
  }
  await cardRepository.setPositions(
    ids.map((id, index) => ({id, position: index * POSITION_GAP})),
    boardId,
    session
  );
  return cardRepository.listOrderedForList(listId, boardId, session);
}

/** Re-space a list's cards evenly. Used as a fallback when a gap is exhausted. */
async function respaceList(
  boardId: Types.ObjectId,
  listId: Types.ObjectId,
  session: ProductSession,
  listDoc?: {cardOrder?: Types.ObjectId[]}
) {
  const list = listDoc ?? (await listRepository.findByIdForBoard(listId.toString(), boardId, session));
  const cards = (await cardRepository.listOrderedForList(listId, boardId, session)) ?? [];
  const ids = list
    ? (list.cardOrder ?? []).map(id => id.toString()).filter(id => cards.some(card => card._id.toString() === id))
    : [];
  for (const card of cards) {
    if (!ids.includes(card._id.toString())) ids.push(card._id.toString());
  }
  await cardRepository.setPositions(
    ids.map((id, index) => ({id, position: index * POSITION_GAP})),
    boardId,
    session
  );
}

type SetCardMemberInput = {
  userId: string;
  action: 'add' | 'remove';
  expectedRevision?: number;
};

function isBoardOwner(actor: Actor, board: BoardDocument): boolean {
  return board.ownerId.equals(actor.actorId);
}

export type CommentReactionsDto = Record<string, {count: number; userIds: string[]}>;

/** Reads one stored emoji value, whichever shape it was saved in. */
function readEmojiReaction(value: unknown): {userIds: string[]; legacy: number} {
  if (typeof value === 'number') {
    return {userIds: [], legacy: Number.isFinite(value) && value > 0 ? Math.floor(value) : 0};
  }
  if (value && typeof value === 'object') {
    const record = value as {userIds?: unknown; legacy?: unknown};
    const userIds = Array.isArray(record.userIds)
      ? [...new Set(record.userIds.map(id => String(id)))]
      : [];
    const legacy =
      typeof record.legacy === 'number' && Number.isFinite(record.legacy) && record.legacy > 0
        ? Math.floor(record.legacy)
        : 0;
    return {userIds, legacy};
  }
  return {userIds: [], legacy: 0};
}

/**
 * The client's view of a comment's reactions: who reacted, and a count that
 * also includes anonymous legacy counts. Emojis nobody holds are omitted.
 */
export function serializeReactions(stored: CardComment['reactions']): CommentReactionsDto {
  const out: CommentReactionsDto = {};
  if (!stored || typeof stored !== 'object') return out;
  for (const [emoji, value] of Object.entries(stored)) {
    const {userIds, legacy} = readEmojiReaction(value);
    const count = userIds.length + legacy;
    if (count > 0) out[emoji] = {count, userIds};
  }
  return out;
}

type IncomingComment = NonNullable<CardInput['comments']>[number];

/**
 * The comments to store for a whole-array write. The client owns only what the
 * actor wrote: a stored comment keeps its author, time and reactions, and its
 * text unless the actor wrote it; a new comment is the actor's. Others'
 * comments missing from the write are kept unless the board owner removed them.
 * Reactions are only ever written by the reactions endpoint.
 */
const MENTION_TOKEN = /@\[([0-9a-fA-F]{24})(?:\|[^\]]*)?\]/g;
const mentionedIds = (text: string) => new Set([...text.matchAll(MENTION_TOKEN)].map(m => m[1]));

/**
 * Brings @mention rows and notifications in line with a comment change. Compares the
 * stored comments before and after the write (not what the client sent), so a stale
 * client cannot drop someone else's mentions or announce text that was never saved.
 */
async function syncCommentMentions(
  actor: Actor,
  board: BoardDocument,
  cardId: string,
  beforeComments: CardComment[],
  afterComments: CardComment[]
) {
  const cardObjectId = new Types.ObjectId(cardId);
  const beforeById = new Map(beforeComments.map(c => [c.id, c]));
  const afterIds = new Set(afterComments.map(c => c.id));

  for (const oldComment of beforeComments) {
    if (afterIds.has(oldComment.id)) continue;
    await notificationRepository.deleteMentionsForComment(cardObjectId, oldComment.id);
    await mentionRepository.deleteByComment(cardObjectId, oldComment.id);
  }

  for (const comment of afterComments) {
    const oldComment = beforeById.get(comment.id);
    if (oldComment && oldComment.text === comment.text) continue;

    const previously = oldComment ? mentionedIds(oldComment.text) : new Set<string>();
    const author = (comment.authorId ?? actor.actorId).toString();
    const newlyMentioned: string[] = [];
    for (const userId of mentionedIds(comment.text)) {
      if (userId === author || previously.has(userId)) continue;
      // The server, not the client, decides who is a board member.
      if (await boardMemberService.isMember(board, userId)) newlyMentioned.push(userId);
    }
    if (newlyMentioned.length === 0) continue;

    for (const userId of newlyMentioned) {
      await mentionRepository.upsert({
        boardId: board._id,
        cardId: cardObjectId,
        commentId: comment.id,
        mentionedUserId: new Types.ObjectId(userId),
        mentionedBy: actor.actorId
      });
    }
    await notificationService.notifyMention({
      mentionedUserIds: newlyMentioned,
      actorId: actor.actorId,
      boardId: board._id,
      cardId: cardObjectId,
      commentId: comment.id,
      snippet: comment.text.replace(MENTION_TOKEN, '@user').slice(0, 100),
      boardName: board.name
    });
  }
}

function mergeComments(
  actor: Actor,
  board: BoardDocument,
  stored: CardComment[] | undefined,
  incoming: IncomingComment[]
): CardComment[] {
  const byId = new Map((stored ?? []).map(c => [c.id, c]));
  const mine = (c: CardComment) => Boolean(c.authorId?.equals(actor.actorId));
  const merged: CardComment[] = incoming.map(c => {
    const before = byId.get(c.id);
    if (!before) {
      return {
        id: c.id,
        authorId: actor.actorId,
        parentId: c.parentId ?? null,
        text: c.text,
        reactions: {},
        createdAt: c.createdAt ? new Date(c.createdAt) : new Date()
      };
    }
    return {
      id: before.id,
      authorId: before.authorId,
      parentId: before.parentId,
      text: mine(before) ? c.text : before.text,
      reactions: before.reactions ?? {},
      createdAt: before.createdAt
    };
  });
  const kept = new Set(incoming.map(c => c.id));
  const othersRemoved = (stored ?? []).filter(c => !kept.has(c.id) && !mine(c));
  if (othersRemoved.length && !isBoardOwner(actor, board)) merged.push(...othersRemoved);
  return merged;
}

/**
 * Media a card may point at: the actor's own, this board's, or what the card
 * already shows. Anything else is one error, so the response does not reveal
 * whether an id exists elsewhere.
 */
async function assertUsableMedia(actor: Actor, board: BoardDocument, ids: string[], already: Types.ObjectId[]) {
  const known = new Set(already.map(String));
  const wanted = [...new Set(ids)].filter(id => !known.has(id));
  if (wanted.length === 0) return;
  const found = await mediaRepository.findByIds(wanted);
  const usable = found.filter(m => m.ownerId.equals(actor.actorId) || m.boardId?.equals(board._id));
  if (usable.length !== wanted.length) {
    throw new ApiError(400, ErrorCodes.MEDIA_NOT_FOUND, 'That file is not available on this board');
  }
}

/**
 * Who may comment, and so react, on a board. Read access is already proven by
 * the route; `members` narrows it to the owner and accepted collaborators
 * (viewers included), `editors` to write access.
 */
function canComment(board: BoardDocument, level: BoardAccessLevel | undefined): boolean {
  if (!level || level === 'none') return false;
  const rule = board.settings?.commentPermission ?? 'members';
  if (rule === 'everyone') return true;
  if (rule === 'editors') return canWrite(level);
  return level === 'owner' || level === 'editor' || level === 'viewer';
}

function mediaIdsOf(card: CardDocument): string[] {
  return [
    ...(card.coverMediaId ? [card.coverMediaId.toString()] : []),
    ...card.mediaIds.map(id => id.toString())
  ];
}

/** `mediaDocs`: the card's media, already loaded (see `serializeCards`); fetched when absent. */
async function serializeCard(card: CardDocument, mediaDocs?: Awaited<ReturnType<typeof mediaRepository.findByIds>>) {
  mediaDocs ??= await mediaRepository.findByIds(mediaIdsOf(card));
  const coverMedia = card.coverMediaId
    ? mediaDocs.find(doc => doc._id.equals(card.coverMediaId))
    : undefined;
  const cardMedia = card.mediaIds
    .map(id => mediaDocs.find(doc => doc._id.equals(id)))
    .filter((doc): doc is NonNullable<typeof doc> => Boolean(doc));

  const imageUrl = coverMedia?.url ?? null;

  return {
    id: card._id.toString(),
    boardId: card.boardId.toString(),
    listId: card.listId.toString(),
    position: card.position,
    title: card.title,
    desc: card.desc,
    coverMediaId: card.coverMediaId ? card.coverMediaId.toString() : null,
    coverSize: card.coverSize,
    labelIds: card.labelIds,
    memberIds: card.memberIds.map(id => id.toString()),
    dueDate: card.dueDate,
    startDate: card.startDate,
    location: card.location,
    watching: card.watching,
    mediaIds: card.mediaIds.map(id => id.toString()),
    comments: (card.comments ?? []).map(c => ({
      id: c.id,
      authorId: c.authorId ? c.authorId.toString() : null,
      parentId: c.parentId ?? null,
      text: c.text,
      reactions: serializeReactions(c.reactions),
      createdAt: c.createdAt
    })),
    archived: card.archived,
    done: card.done,
    doneAt: card.doneAt ?? null,
    createdBy: card.createdBy?.toString() ?? null,
    lastEditedBy: card.lastEditedBy?.toString() ?? null,
    lastEditedAt: card.lastEditedAt ?? null,
    createdAt: card.createdAt,
    updatedAt: card.updatedAt,
    // Consistent image field across REST and realtime payloads.
    imageUrl,
    image: imageUrl ? {url: imageUrl} : null,
    coverImageUrl: imageUrl,
    // The cover's media kind, so a client can tell a photo cover from a video
    // cover and render the right element.
    coverKind: coverMedia?.kind ?? null,
    media: cardMedia.map(doc => ({
      id: doc._id.toString(),
      url: doc.url,
      name: doc.originalName,
      mimeType: doc.mimeType,
      sizeBytes: doc.sizeBytes,
      kind: doc.kind,
      createdAt: doc.createdAt
    }))
  };
}

async function requireCardForBoard(
  cardId: string,
  boardId: Types.ObjectId,
  session?: ProductSession
) {
  const card = await cardRepository.findByIdForBoard(cardId, boardId, session);
  if (!card) {
    throw new ApiError(404, ErrorCodes.CARD_NOT_FOUND, 'Card not found');
  }
  return card;
}

async function requireListForBoard(
  listId: string,
  boardId: Types.ObjectId,
  session?: ProductSession
) {
  const list = await listRepository.findByIdForBoard(listId, boardId, session);
  if (!list) {
    throw new ApiError(404, ErrorCodes.LIST_NOT_FOUND, 'List not found');
  }
  return list;
}

/**
 * Rejects an order that names cards the target list does not hold.
 *
 * Checking board ownership alone is not enough. A card sitting in a different
 * list of the same board passes such a check, which leaves it in two lists'
 * `cardOrder` at once while its `listId` still names only one of them: the card
 * then renders twice, and moving it updates only one of the two. Ids from
 * another board must be caught by the same guard, since an order is exactly the
 * place where a stray id from a different board would be smuggled in.
 *
 * `alsoAllowed` names cards that legitimately appear in the order despite not
 * belonging to the list yet — the card being moved, whose `listId` is still the
 * source list at the moment the new order is validated.
 */
export async function assertOrderFitsList(
  boardId: Types.ObjectId,
  listId: string,
  order: string[],
  alsoAllowed: string[] = []
) {
  const cards = await cardRepository.listByBoard(boardId, true);
  const inList = new Set(
    cards
      .filter(card => card.listId.toString() === listId)
      .map(card => card._id.toString()),
  );
  const extra = new Set(alsoAllowed);

  if (order.some(id => !inList.has(id) && !extra.has(id))) {
    throw new ApiError(
      404,
      ErrorCodes.CARD_NOT_FOUND,
      'One or more cards in that order do not belong to this list',
    );
  }
}

/** Which of a card's changeable facets the patch touched — drives the audit type. */
function actionTypeForCardPatch(patch: Record<string, unknown>): ActivityActionType {
  if ('done' in patch) return 'card.status_changed';
  if ('archived' in patch) return 'card.archived';
  if ('memberIds' in patch) return 'card.assigned';
  return 'card.updated';
}

/** Card fields whose change is not an edit of the card itself. */
const NOT_AN_EDIT = ['comments', 'watching'];

/** Who made and last edited cards that predate those fields, from the activity log. Changes only the copies in memory. */
async function fillAuthorsFromLog(cards: CardDocument[]) {
  const old = cards.filter(card => !card.createdBy);
  if (old.length === 0) return;
  const entries = await activityLogRepository.listCardEdits(old[0].boardId, old.map(card => card._id.toString()));
  const byCard = new Map(old.map(card => [card._id.toString(), card]));
  // Oldest first, so the last edit seen is the latest.
  for (const entry of entries) {
    const card = byCard.get(entry.targetId ?? '');
    if (!card) continue;
    if (entry.actionType === 'card.created') {
      card.createdBy = entry.userId;
      continue;
    }
    const fields = (entry.metadata?.fields as string[] | undefined) ?? [];
    if (fields.length > 0 && fields.every(field => NOT_AN_EDIT.includes(field))) continue;
    if (card.lastEditedAt && card.lastEditedAt > entry.createdAt) continue;
    card.lastEditedBy = entry.userId;
    card.lastEditedAt = entry.createdAt;
  }
}

/** Many cards with one media query, instead of one per card. */
async function serializeCards(cards: CardDocument[]) {
  await fillAuthorsFromLog(cards);
  const mediaDocs = await mediaRepository.findByIds([...new Set(cards.flatMap(mediaIdsOf))]);
  return Promise.all(cards.map(card => serializeCard(card, mediaDocs)));
}

export const cardService = {
  serialize: serializeCard,
  serializeMany: serializeCards,

  async list(board: BoardDocument) {
    return serializeCards(await cardRepository.listByBoard(board._id));
  },

  async create(actor: Actor, board: BoardDocument, input: CreateCardInput) {
    // Assignees are owner-managed, including on the initial create. Otherwise
    // an editor could bypass the dedicated assignment route by creating a card
    // that already names people.
    if ((input.memberIds?.length ?? 0) > 0 && !isBoardOwner(actor, board)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'Only the board owner can assign members'
      );
    }
    await assertUsableMedia(
      actor,
      board,
      [...(input.mediaIds ?? []), ...(input.coverMediaId ? [input.coverMediaId] : [])],
      []
    );

    const result = await withProductTransaction(async session => {
      // A card may only be filed under a list on its own board, so the target list
      // is proven before anything is written.
      const targetList = await requireListForBoard(input.listId, board._id, session);
      const revision = await bumpBoardRevision(board._id, undefined, session);

      const siblings = await orderedCardsForList(board._id, new Types.ObjectId(input.listId), session, targetList);
      const position =
        siblings.length === 0
          ? 0
          : siblings[siblings.length - 1].position == null
            ? siblings.length * POSITION_GAP
            : siblings[siblings.length - 1].position! + POSITION_GAP;

      const card = await cardRepository.create(
        {
          boardId: board._id,
          listId: new Types.ObjectId(input.listId),
          position,
          title: input.title,
          desc: input.desc ?? '',
          coverMediaId: input.coverMediaId ? new Types.ObjectId(input.coverMediaId) : null,
          coverSize: input.coverSize ?? 'medium',
          labelIds: input.labelIds ?? [],
          memberIds: (input.memberIds ?? []).map(id => new Types.ObjectId(id)),
          dueDate: input.dueDate ? new Date(input.dueDate) : null,
          startDate: input.startDate ? new Date(input.startDate) : null,
          location: input.location ?? null,
          watching: input.watching ?? false,
          mediaIds: (input.mediaIds ?? []).map(id => new Types.ObjectId(id)),
          comments: mergeComments(actor, board, [], input.comments ?? []),
          createdBy: actor.actorId
        },
        session
      );

      // Keep the legacy array in sync for boards that have never been written
      // since the position field landed, so a read that falls back to it still
      // sees the new card.
      await listRepository.update(
        input.listId,
        board._id,
        {cardOrder: [...(await listOrderOf(input.listId, board._id, session)), card._id]},
        session
      );

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'card.created',
        targetType: 'card',
        targetId: card._id.toString(),
        metadata: {title: card.title, listId: input.listId},
        revision
      });

      return {card, revision, activity};
    });

    const body = {card: await serializeCard(result.card), revision: result.revision};
    return body;
  },

  async update(actor: Actor, board: BoardDocument, cardId: string, input: CardInput) {
    // The general card PATCH accepts memberIds for local imports and older
    // clients, but assignment itself is an owner-only action. Editors keep
    // their write access for everything else on the card.
    if (input.memberIds !== undefined && !isBoardOwner(actor, board)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'Only the board owner can assign members'
      );
    }

    const result = await withProductTransaction(async session => {
      const before = await requireCardForBoard(cardId, board._id, session);
      const media = [...(input.mediaIds ?? []), ...(input.coverMediaId ? [input.coverMediaId] : [])];
      await assertUsableMedia(actor, board, media, [
        ...(before.mediaIds ?? []),
        ...(before.coverMediaId ? [before.coverMediaId] : [])
      ]);
      const revision = await bumpBoardRevision(board._id, undefined, session);

      const patch: Record<string, unknown> = {};
      if (input.title !== undefined) patch.title = input.title;
      if (input.desc !== undefined) patch.desc = input.desc;
      if (input.coverSize !== undefined) patch.coverSize = input.coverSize;
      if (input.labelIds !== undefined) patch.labelIds = input.labelIds;
      if (input.watching !== undefined) patch.watching = input.watching;
      if (input.archived !== undefined) patch.archived = input.archived;
      if (input.done !== undefined) {
        patch.done = input.done;
        patch.doneAt = input.done ? new Date() : null;
      }
      if (input.coverMediaId !== undefined) {
        patch.coverMediaId = input.coverMediaId ? new Types.ObjectId(input.coverMediaId) : null;
      }
      if (input.memberIds !== undefined) {
        patch.memberIds = input.memberIds.map(id => new Types.ObjectId(id));
      }
      if (input.mediaIds !== undefined) {
        patch.mediaIds = input.mediaIds.map(id => new Types.ObjectId(id));
      }
      if (input.dueDate !== undefined) {
        patch.dueDate = input.dueDate ? new Date(input.dueDate) : null;
      }
      if (input.startDate !== undefined) {
        patch.startDate = input.startDate ? new Date(input.startDate) : null;
      }
      if (input.location !== undefined) patch.location = input.location;
      if (input.comments !== undefined) {
        // Stored comments are read in this transaction, so a concurrent
        // reaction toggle conflicts and retries rather than being lost.
        patch.comments = mergeComments(actor, board, before.comments, input.comments);
      }

      const fields = Object.keys(patch);
      if (fields.some(field => !NOT_AN_EDIT.includes(field))) {
        patch.lastEditedBy = actor.actorId;
        patch.lastEditedAt = new Date();
      }
      await cardRepository.update(cardId, board._id, patch, session);
      const updated = await requireCardForBoard(cardId, board._id, session);

      const actionType = actionTypeForCardPatch(patch);
      const metadata: Record<string, unknown> = {
        fields,
        title: updated.title
      };
      if (input.title !== undefined && input.title !== before.title) {
        metadata.before = {title: before.title};
      }
      if ('done' in patch) metadata.done = updated.done;
      if ('archived' in patch) metadata.archived = updated.archived;
      if ('memberIds' in patch) {
        metadata.before = {
          ...((metadata.before as object) ?? {}),
          memberIds: before.memberIds.map(id => id.toString())
        };
        metadata.memberIds = updated.memberIds.map(id => id.toString());
      }

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType,
        targetType: 'card',
        targetId: cardId,
        metadata,
        revision
      });

      return {before, updated, revision, activity};
    });

    // After the commit: mention rows, notifications and emails must not hold the board's
    // transaction open, run twice on a retry, or outlive an aborted write.
    if (input.comments !== undefined) {
      await syncCommentMentions(actor, board, cardId, result.before.comments ?? [], result.updated.comments ?? []);
    }

    const body = {card: await serializeCard(result.updated), revision: result.revision};
    return body;
  },

  /**
   * Toggles the caller's reaction on one comment: adds them to the emoji if
   * they are not on it, removes them if they are.
   *
   * Every write is a single conditional update that touches only the caller's
   * own id (`$addToSet` / `$pull`), so different people reacting at once never
   * overwrite each other. If a condition no longer holds by the time the write
   * lands (the state moved under us), the comment is re-read and the decision
   * made again.
   *
   * No activity entry: a reaction is not something the feed shows. The board
   * revision still advances, which is what makes collaborators' polls resync.
   */
  async toggleCommentReaction(
    actor: Actor,
    board: BoardDocument,
    access: BoardAccessLevel | undefined,
    cardId: string,
    commentId: string,
    emoji: string
  ) {
    if (!canComment(board, access)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'You do not have permission to react to comments on this board'
      );
    }

    const userId = actor.actorId;
    const result = await withProductTransaction(async session => {
      let toggled = false;
      for (let attempt = 0; attempt < 4 && !toggled; attempt += 1) {
        const card = await requireCardForBoard(cardId, board._id, session);
        const comment = (card.comments ?? []).find(c => c.id === commentId);
        if (!comment) {
          throw new ApiError(404, ErrorCodes.COMMENT_NOT_FOUND, 'Comment not found');
        }

        const stored = comment.reactions;
        const isObject = Boolean(stored) && typeof stored === 'object' && !Array.isArray(stored);
        const reactions = isObject ? (stored as Record<string, unknown>) : {};
        const current = reactions[emoji];
        const hasReacted = readEmojiReaction(current).userIds.includes(userId.toString());

        if (hasReacted) {
          const res = await cardRepository.removeReaction(
            cardId, board._id, commentId, emoji, userId, session
          );
          if (res.modifiedCount > 0) {
            await cardRepository.unsetEmptyReaction(cardId, board._id, commentId, emoji, session);
            toggled = true;
          }
          continue;
        }

        if (current === undefined && Object.keys(reactions).length >= MAX_COMMENT_REACTION_EMOJIS) {
          throw new ApiError(
            400,
            ErrorCodes.VALIDATION_ERROR,
            `A comment can hold at most ${MAX_COMMENT_REACTION_EMOJIS} different reactions`
          );
        }
        if (!isObject) {
          await cardRepository.resetMalformedReactions(cardId, board._id, commentId, session);
        }
        if (typeof current === 'number') {
          await cardRepository.convertLegacyReaction(
            cardId, board._id, commentId, emoji, current, session
          );
        }
        const res = await cardRepository.addReaction(
          cardId, board._id, commentId, emoji, userId, MAX_COMMENT_REACTION_EMOJIS, session
        );
        toggled = res.modifiedCount > 0;
      }

      if (!toggled) {
        throw new ApiError(
          409,
          ErrorCodes.REVISION_CONFLICT,
          'That comment is changing too quickly. Try again.'
        );
      }

      const revision = await bumpBoardRevision(board._id, undefined, session);
      const updated = await requireCardForBoard(cardId, board._id, session);
      const comment = (updated.comments ?? []).find(c => c.id === commentId);
      return {revision, reactions: serializeReactions(comment?.reactions)};
    });

    return {
      comment: {id: commentId, reactions: result.reactions},
      revision: result.revision
    };
  },

  /**
   * Attributes old anonymous reactions to the person who made them.
   *
   * Before reactions were stored per person, the server kept only counts and
   * each browser remembered its own reactions. The browser sends what it
   * remembers; each claim turns one anonymous unit on that emoji into this
   * person's named reaction (the total is unchanged). Claims that no longer
   * apply -- no anonymous unit left, already reacted, card or comment gone --
   * are skipped rather than failing the batch. The server cannot verify a
   * claim, which is acceptable because it never changes a count and only
   * ever applies to reactions that are anonymous anyway.
   */
  async claimLegacyReactions(
    actor: Actor,
    board: BoardDocument,
    access: BoardAccessLevel | undefined,
    claims: {cardId: string; commentId: string; emoji: string}[]
  ) {
    if (!canComment(board, access)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'You do not have permission to react to comments on this board'
      );
    }
    const userId = actor.actorId;
    return withProductTransaction(async session => {
      let claimed = 0;
      for (const claim of claims) {
        const card = await cardRepository.findByIdForBoard(claim.cardId, board._id, session);
        const comment = card?.comments?.find(c => c.id === claim.commentId);
        if (!card || !comment) continue;
        const reactions =
          comment.reactions && typeof comment.reactions === 'object' && !Array.isArray(comment.reactions)
            ? (comment.reactions as Record<string, unknown>)
            : {};
        const current = reactions[claim.emoji];
        if (typeof current === 'number') {
          if (current < 1) continue;
          await cardRepository.convertLegacyReaction(
            claim.cardId, board._id, claim.commentId, claim.emoji, current, session
          );
        }
        const res = await cardRepository.claimLegacyReaction(
          claim.cardId, board._id, claim.commentId, claim.emoji, userId, session
        );
        claimed += res.modifiedCount;
      }
      const revision = claimed > 0 ? await bumpBoardRevision(board._id, undefined, session) : undefined;
      return {claimed, revision};
    });
  },

  /**
   * Assigns or unassigns one board member. The route already requires the
   * owner; the check here keeps the rule with the data write too. The target
   * must be the owner or an accepted collaborator, never a pending invite or
   * an arbitrary account id.
   */
  async setMember(
    actor: Actor,
    board: BoardDocument,
    cardId: string,
    input: SetCardMemberInput
  ) {
    if (!isBoardOwner(actor, board)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'Only the board owner can assign members'
      );
    }

    // Removing stays allowed for a stale assignee (someone who has since left
    // the board), so the owner can clean up a card. Adding must name a current
    // owner or accepted collaborator.
    if (
      input.action === 'add' &&
      !(await boardMemberService.isMember(board, input.userId))
    ) {
      throw new ApiError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'That person is not a member of this board'
      );
    }

    const memberId = new Types.ObjectId(input.userId);
    const result = await withProductTransaction(async session => {
      const before = await requireCardForBoard(cardId, board._id, session);
      const revision = await bumpBoardRevision(
        board._id,
        undefined,
        session
      );

      const currentIds = before.memberIds.map(id => id.toString());
      const memberIds =
        input.action === 'add'
          ? [...new Set([...currentIds, input.userId])].map(
              id => new Types.ObjectId(id)
            )
          : currentIds
              .filter(id => id !== input.userId)
              .map(id => new Types.ObjectId(id));

      await cardRepository.update(
        cardId,
        board._id,
        {memberIds, lastEditedBy: actor.actorId, lastEditedAt: new Date()},
        session
      );
      const updated = await requireCardForBoard(cardId, board._id, session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'card.assigned',
        targetType: 'card',
        targetId: cardId,
        metadata: {
          fields: ['memberIds'],
          title: updated.title,
          userId: memberId.toString(),
          action: input.action,
          memberIds: updated.memberIds.map(id => id.toString())
        },
        revision
      });

      return {updated, revision, activity};
    });

    return {
      card: await serializeCard(result.updated),
      revision: result.revision
    };
  },

  /**
   * Moves a card, possibly to another list. Both lists' order arrays are
   * rewritten, because leaving the old one holding the card would show it twice
   * and dropping the new one would hide it.
   */
  async move(actor: Actor, board: BoardDocument, cardId: string, input: MoveCardInput) {
    const result = await withProductTransaction(async session => {
      const card = await requireCardForBoard(cardId, board._id, session);
      const targetList = await requireListForBoard(input.listId, board._id, session);

      if (input.cardOrder) {
        await assertOrderFitsList(
          board._id,
          targetList._id.toString(),
          input.cardOrder,
          [cardId],
        );
      }

      // Only a whole-list order can overwrite someone else's move; anchors cannot.
      const revision = await bumpBoardRevision(
        board._id,
        input.cardOrder ? input.expectedRevision : undefined,
        session
      );

      // The move is now a single-row write: `listId` + `position`. No sibling
      // card is touched, so concurrent moves to different cards can never
      // clobber each other the way the old full-`cardOrder`-array write did.
      const siblings = (await orderedCardsForList(board._id, targetList._id, session, targetList))
        .filter(cardDoc => cardDoc._id.toString() !== cardId);

      // Prefer the fractional-indexing anchors when the client sent them: the
      // new position is computed from the neighbours' *current* positions, so
      // a concurrent move of another card between the same two neighbours never
      // reorders or reverts this one.
      let beforePos: number | null | undefined;
      let afterPos: number | null | undefined;
      let useAnchors = false;
      if (input.beforeId || input.afterId) {
        const beforeCard = input.beforeId
          ? siblings.find(cardDoc => cardDoc._id.toString() === input.beforeId)
          : undefined;
        const afterCard = input.afterId
          ? siblings.find(cardDoc => cardDoc._id.toString() === input.afterId)
          : undefined;
        if (input.beforeId && !beforeCard) useAnchors = false;
        else if (input.afterId && !afterCard) useAnchors = false;
        else {
          useAnchors = true;
          beforePos = beforeCard?.position;
          afterPos = afterCard?.position;
        }
      }

      let index: number;
      let position: number;
      if (useAnchors) {
        position = positionBetween(beforePos, afterPos);
        // Keep `index` meaningful for the legacy array sync below.
        if (input.beforeId && input.afterId) {
          const beforeIndex = siblings.findIndex(cardDoc => cardDoc._id.toString() === input.beforeId);
          index = beforeIndex === -1 ? siblings.length : beforeIndex + 1;
        } else if (input.beforeId) {
          const beforeIndex = siblings.findIndex(cardDoc => cardDoc._id.toString() === input.beforeId);
          index = beforeIndex === -1 ? siblings.length : beforeIndex + 1;
        } else if (input.afterId) {
          const afterIndex = siblings.findIndex(cardDoc => cardDoc._id.toString() === input.afterId);
          index = afterIndex === -1 ? siblings.length : afterIndex;
        } else {
          index = siblings.length;
        }
      } else {
        if (input.appendToEnd) {
          // Append to the end of the list. The position comes from the shared
          // position utility, using the *current* position of the list's last
          // card, so a card moved here lands after everything else even when
          // the client's view of the list was stale.
          index = siblings.length;
          beforePos = siblings.length > 0 ? siblings[siblings.length - 1]?.position : undefined;
          afterPos = undefined;
          position = positionAtEnd(beforePos);
        } else if (typeof input.index === 'number') {
          index = Math.min(Math.max(input.index, 0), siblings.length);
          beforePos = index > 0 ? siblings[index - 1]?.position : undefined;
          afterPos = index < siblings.length ? siblings[index]?.position : undefined;
          position = positionBetween(beforePos, afterPos);
        } else if (input.cardOrder) {
          const found = input.cardOrder.indexOf(cardId);
          index = found === -1 ? siblings.length : Math.min(Math.max(found, 0), siblings.length);
          beforePos = index > 0 ? siblings[index - 1]?.position : undefined;
          afterPos = index < siblings.length ? siblings[index]?.position : undefined;
          position = positionBetween(beforePos, afterPos);
        } else {
          index = siblings.length;
          beforePos = index > 0 ? siblings[index - 1]?.position : undefined;
          afterPos = index < siblings.length ? siblings[index]?.position : undefined;
          position = positionBetween(beforePos, afterPos);
        }
      }

      if (needsRespace(beforePos, afterPos)) {
        await respaceList(board._id, targetList._id, session, targetList);
        const refreshed = (await orderedCardsForList(board._id, targetList._id, session, targetList))
          .filter(cardDoc => cardDoc._id.toString() !== cardId);
        const refreshedBefore = useAnchors
          ? refreshed.find(cardDoc => cardDoc._id.toString() === input.beforeId)?.position
          : index > 0 ? refreshed[index - 1]?.position : undefined;
        const refreshedAfter = useAnchors
          ? refreshed.find(cardDoc => cardDoc._id.toString() === input.afterId)?.position
          : index < refreshed.length ? refreshed[index]?.position : undefined;
        position = positionBetween(refreshedBefore, refreshedAfter);
      }

      await cardRepository.move(cardId, board._id, targetList._id, position, session);

      // Keep the legacy array in sync for boards that have never been written
      // since the position field landed, so a read that falls back to it still
      // sees the moved card in its new place.
      if (card.listId.toString() !== targetList._id.toString()) {
        const sourceOrder = (
          await listOrderOf(card.listId.toString(), board._id, session)
        ).filter(id => id.toString() !== cardId);
        await listRepository.update(card.listId.toString(), board._id, {cardOrder: sourceOrder}, session);
      }
      const targetOrder = (await listOrderOf(targetList._id.toString(), board._id, session)).filter(
        id => id.toString() !== cardId
      );
      targetOrder.splice(index, 0, new Types.ObjectId(cardId));
      await listRepository.update(targetList._id.toString(), board._id, {cardOrder: targetOrder}, session);

      const moved = await requireCardForBoard(cardId, board._id, session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'card.moved',
        targetType: 'card',
        targetId: cardId,
        metadata: {
          title: moved.title,
          fromListId: card.listId.toString(),
          toListId: targetList._id.toString()
        },
        revision
      });

      return {
        moved,
        listId: targetList._id.toString(),
        revision,
        activity
      };
    });

    const body = {
      card: await serializeCard(result.moved),
      listId: result.listId,
      revision: result.revision
    };
    return body;
  },

  /** Sets a list's card order, after checking every id is a card of this board. */
  async reorder(
    actor: Actor,
    board: BoardDocument,
    listId: string,
    cardOrder: string[],
    expectedRevision?: number
  ) {
    const result = await withProductTransaction(async session => {
      await requireListForBoard(listId, board._id, session);
      await assertOrderFitsList(board._id, listId, cardOrder);

      const revision = await bumpBoardRevision(board._id, expectedRevision, session);
      await listRepository.update(listId, board._id, {
        cardOrder: cardOrder.map(id => new Types.ObjectId(id))
      }, session);
      await cardRepository.setPositions(
        cardOrder.map((id, index) => ({id, position: index * POSITION_GAP})),
        board._id,
        session
      );
      const updated = await requireListForBoard(listId, board._id, session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'list.updated',
        targetType: 'list',
        targetId: listId,
        metadata: {fields: ['cardOrder'], name: updated.name},
        revision
      });

      return {updated, revision, activity};
    });

    return {cardOrder, revision: result.revision};
  },

  async remove(
    actor: Actor,
    board: BoardDocument,
    cardId: string
  ) {
    // Files uploaded into this card go with it; library files it only points at stay.
    const files = Types.ObjectId.isValid(cardId) ? await mediaRepository.listByCard(new Types.ObjectId(cardId)) : [];
    const result = await withProductTransaction(async session => {
      const doomed = await requireCardForBoard(cardId, board._id, session);
      const revision = await bumpBoardRevision(board._id, undefined, session);

      const order = (
        await listOrderOf(doomed.listId.toString(), board._id, session)
      ).filter(id => id.toString() !== cardId);
      await listRepository.update(
        doomed.listId.toString(),
        board._id,
        {cardOrder: order},
        session
      );
      await cardRepository.delete(cardId, board._id, session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'card.deleted',
        targetType: 'card',
        targetId: cardId,
        metadata: {title: doomed.title, listId: doomed.listId.toString()},
        revision
      });

      return {revision, activity};
    });

    const id = new Types.ObjectId(cardId);
    await mediaRepository.deleteByCard(id);
    await mentionRepository.deleteByCard(id);
    await notificationRepository.deleteMentionsForCard(id);
    await destroyMediaAssets(files);

    const body = {message: 'Card deleted', revision: result.revision};
    return body;
  }
};

/**
 * Reads a list's current card order. Session-aware so that inside a
 * transaction the read observes the same snapshot the writes commit against.
 */
async function listOrderOf(
  listId: string,
  boardId: Types.ObjectId,
  session?: ProductSession
): Promise<Types.ObjectId[]> {
  const list = await listRepository.findByIdForBoard(listId, boardId, session);
  return list ? [...list.cardOrder] : [];
}
