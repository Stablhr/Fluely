import {Types} from 'mongoose';
import {isOwnCloudinaryUrl} from '../utils/cloudinaryUrl';
import {boardRepository} from '../repositories/board.repository';
import {boardCollaboratorRepository} from '../repositories/boardCollaborator.repository';
import {userRepository} from '../repositories/user.repository';
import {
  getBoardAccessLevel,
  isPubliclyAddressable,
  resolveAccessLevel
} from './boardAccess.service';
import {bumpBoardRevision} from './boardRevision';
import {listRepository} from '../repositories/list.repository';
import {cardRepository} from '../repositories/card.repository';
import {mediaRepository} from '../repositories/media.repository';
import {mentionRepository} from '../repositories/mention.repository';
import {notificationRepository} from '../repositories/notification.repository';
import {destroyMediaAssets} from './media.service';
import {activityLogRepository} from '../repositories/activityLog.repository';
import {listService} from './list.service';
import {cardService} from './card.service';
import {activityService} from './activity.service';
import {withProductTransaction} from '../utils/transaction';
import {ApiError} from '../utils/error';
import {ErrorCodes} from '../constants/errorCodes';
import {createPublicSlug} from '../utils/slug';
import {Actor} from '../utils/actor';
import {BoardDocument} from '../models/Board.model';
import {BoardAccessLevel, BoardVisibility} from '../constants/product';
import {logger} from '../logging/logger';
import {env} from '../config/env';

/**
 * The plain shape produced by `toObject()`. Deliberately not `BoardDocument`,
 * which carries the whole mongoose.Document surface that a serialized row does
 * not have.
 */
type BoardShape = {
  _id: Types.ObjectId;
  name: string;
  description: string;
  visibility: BoardVisibility;
  publicSlug: string | null;
  background: string;
  backgroundMediaId: Types.ObjectId | null;
  labels: {id: string; name: string; color: string}[];
  template: string;
  settings: {commentPermission: string; selfJoin: boolean};
  listOrder: Types.ObjectId[];
  revision: number;
  ownerId: Types.ObjectId;
  workspaceId: Types.ObjectId | null;
  archivedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

type BoardRow = BoardShape & {access: BoardAccessLevel};

function toRow(board: BoardDocument, access: BoardAccessLevel): BoardRow {
  return {...(board.toObject() as unknown as BoardShape), access};
}

type CreateBoardInput = {
  name: string;
  description?: string;
  visibility?: BoardVisibility;
  background?: string;
  settings?: {commentPermission?: string; selfJoin?: boolean};
  labels?: {id: string; name: string; color: string}[];
  template?: string;
};

type UpdateBoardInput = {
  name?: string;
  description?: string;
  background?: string;
  backgroundMediaId?: string | null;
  labels?: {id: string; name: string; color: string}[];
  listOrder?: string[];
  archivedAt?: string | null;
  settings?: {commentPermission?: 'everyone' | 'members' | 'editors'; selfJoin?: boolean};
  expectedRevision?: number;
};

const fullName = (owner: {firstName: string; lastName: string} | null | undefined) =>
  owner ? `${owner.firstName} ${owner.lastName}`.trim() : '';

/** `ownerName` comes prefetched for lists (see `presentRows`); a single board looks it up. */
async function serializeBoard(board: BoardRow, ownerName?: string) {
  const isPublic = board.visibility === 'public';
  ownerName ??= fullName(await userRepository.findById(board.ownerId.toString()));
  return {
    id: board._id.toString(),
    name: board.name,
    description: board.description,
    visibility: board.visibility,
    // A dormant slug is withheld, so an un-published board never leaks the
    // handle that used to work.
    publicSlug: isPublic ? board.publicSlug : null,
    background: board.background,
    backgroundMediaId: board.backgroundMediaId
      ? board.backgroundMediaId.toString()
      : null,
    labels: board.labels,
    template: board.template,
    settings: board.settings,
    listOrder: (board.listOrder ?? []).map(id => id.toString()),
    revision: board.revision,
    ownerId: board.ownerId.toString(),
    ownerName,
    workspaceId: board.workspaceId ? board.workspaceId.toString() : null,
    access: board.access,
    archivedAt: board.archivedAt,
    createdAt: board.createdAt,
    updatedAt: board.updatedAt
  };
}


/**
 * The media a background may point at: an image that still exists, scoped to
 * this very board, and stored on our Cloudinary. Anything else is one error, so
 * the response does not reveal whether an id exists on another board.
 */
async function resolveBackgroundMedia(board: BoardDocument, mediaId: string) {
  const media = await mediaRepository.findById(mediaId);
  if (
    !media ||
    !media.boardId ||
    !media.boardId.equals(board._id) ||
    media.kind !== 'image' ||
    !isOwnCloudinaryUrl(media.url)
  ) {
    throw new ApiError(
      400,
      ErrorCodes.INVALID_BACKGROUND_MEDIA,
      'Choose an image uploaded to this board as its background'
    );
  }
  return media;
}

async function primaryWorkspaceId(actor: Actor): Promise<Types.ObjectId | null> {
  const user = await userRepository.findById(actor.actorId.toString());
  return user?.workspaceId ?? null;
}

/** Collides rarely at 12 characters, but the unique index means we must retry. */
async function allocatePublicSlug(): Promise<string> {
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const candidate = createPublicSlug();
    const existing = await boardRepository.findByPublicSlug(candidate);
    if (!existing) return candidate;
  }
  throw new ApiError(
    500,
    ErrorCodes.INTERNAL_ERROR,
    'Could not allocate a public link. Try again.'
  );
}

async function presentRows(
  rows: BoardRow[],
  filter: {visibility?: BoardVisibility; search?: string}
) {
  const search = filter.search?.toLowerCase();
  const filtered = rows
    .filter(row => !filter.visibility || row.visibility === filter.visibility)
    .filter(row => !search || row.name.toLowerCase().includes(search))
    .sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const owners = await userRepository.findNamesByIds([...new Set(filtered.map(row => row.ownerId.toString()))].map(id => new Types.ObjectId(id)));
  const nameById = new Map(owners.map(owner => [owner._id.toString(), fullName(owner)]));
  return Promise.all(filtered.map(row => serializeBoard(row, nameById.get(row.ownerId.toString()) ?? '')));
}

export const boardService = {
  async create(actor: Actor, input: CreateBoardInput) {
    const visibility = input.visibility ?? 'private';
    const workspaceId = await primaryWorkspaceId(actor);

    // A board not attached to a workspace can never be shared with one, so
    // refuse rather than silently creating something unreachable.
    if (visibility === 'workspace' && !workspaceId) {
      throw new ApiError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'Create or join a workspace before sharing a board with one'
      );
    }

    const board = await boardRepository.create({
      name: input.name,
      description: input.description ?? '',
      ownerId: actor.actorId,
      workspaceId,
      visibility,
      publicSlug: visibility === 'public' ? await allocatePublicSlug() : null,
      background: input.background ?? 'default',
      template: input.template ?? 'blank',
      labels: input.labels ?? [],
      settings: {
        commentPermission: (input.settings?.commentPermission ??
          'members') as 'everyone' | 'members' | 'editors',
        selfJoin: input.settings?.selfJoin ?? false
      }
    });

    logger.info(
      {boardId: board._id.toString(), ownerId: actor.actorId.toString()},
      'Board created'
    );

    return await serializeBoard(toRow(board, 'owner'));
  },

  /**
   * `scope=accessible` is the explicit slice: boards you own or were invited to.
   * `scope=discoverable` is the passive slice: workspace and public boards. They
   * are kept apart because the sidebar and the dashboard stats want different
   * ones.
   */
  async list(
    actor: Actor,
    scope: 'accessible' | 'discoverable',
    filter: {visibility?: BoardVisibility; search?: string}
  ) {
    if (scope === 'accessible') {
      const [owned, collaborations] = await Promise.all([
        boardRepository.listOwnedBy(actor.actorId),
        boardCollaboratorRepository.listAcceptedForUser(actor.actorId)
      ]);

      const roleByBoard = new Map<string, 'editor' | 'viewer'>();
      for (const row of collaborations) {
        roleByBoard.set(
          row.boardId.toString(),
          row.role as 'editor' | 'viewer'
        );
      }

      const shared = await boardRepository.listByIds(
        collaborations.map(row => row.boardId)
      );

      const rows: BoardRow[] = [
        ...owned.map(board => toRow(board, 'owner')),
        ...shared.flatMap(board => {
          const role = roleByBoard.get(board._id.toString());
          return role
            ? [
                toRow(
                  board,
                  resolveAccessLevel(actor, board, {
                    collaboration: {role, status: 'accepted'}
                  })
                )
              ]
            : [];
        })
      ];

      return await presentRows(rows, filter);
    }

    const workspaceId = await primaryWorkspaceId(actor);
    const [workspaceBoards, publicBoards] = await Promise.all([
      workspaceId
        ? boardRepository.listWorkspaceVisible(workspaceId, actor.actorId)
        : Promise.resolve([]),
      boardRepository.listPublic()
    ]);

    const rows: BoardRow[] = [
      ...workspaceBoards.map(board => toRow(board, 'workspace-view')),
      ...publicBoards
        .filter(board => !board.ownerId.equals(actor.actorId))
        .map(board => toRow(board, 'public-view'))
    ];

    return await presentRows(rows, filter);
  },

  async get(board: BoardDocument, level: BoardAccessLevel) {
    return await serializeBoard(toRow(board, level));
  },

  /**
   * The board's children in one response.
   *
   * Separate from `get` on purpose: a rename should not drag every card with it,
   * and the client can refresh the shell and the children independently. The
   * board's `listOrder` is authoritative for lists, so the lists come back in
   * that order rather than by their own `position`.
   *
   * `revision` rides along so a polling client can adopt the server's counter
   * after every read. Without it a client that pulls a remote change would keep
   * its stale revision, treat the next poll as new again, and keep sending a
   * revision the server has moved past — which is a conflict on every write.
   */
  async structure(board: BoardDocument) {
    const [lists, cards] = await Promise.all([
      listRepository.listByBoard(board._id),
      cardRepository.listByBoard(board._id)
    ]);

    // The legacy `cardOrder` array is only the authority for lists that have
    // never been written since the position field landed. Once a list has any
    // positioned card, the fractional positions win -- which is what makes a
    // card move a single-row write instead of a whole-list rewrite.
    const cardsByList = new Map<string, typeof cards>();
    for (const card of cards) {
      const key = card.listId.toString();
      const bucket = cardsByList.get(key);
      if (bucket) bucket.push(card);
      else cardsByList.set(key, [card]);
    }
    const derivedOrder = new Map<string, string[]>();
    for (const list of lists) {
      const id = list._id.toString();
      const bucket = cardsByList.get(id) ?? [];
      if (bucket.every(card => typeof card.position === 'number')) {
        derivedOrder.set(
          id,
          [...bucket]
            .sort((left, right) => (left.position as number) - (right.position as number))
            .map(card => card._id.toString())
        );
      } else {
        derivedOrder.set(id, (list.cardOrder ?? []).map(cardId => cardId.toString()));
      }
    }

    const byPosition = new Map(lists.map(list => [list._id.toString(), list]));
    const ordered = (board.listOrder ?? [])
      .map(id => byPosition.get(id.toString()))
      .filter((list): list is NonNullable<typeof list> => Boolean(list));

    // Anything the order array does not mention still belongs to the board;
    // dropping it would hide real work.
    const orphans = lists.filter(list => !board.listOrder.some(id => id.equals(list._id)));

    return {
      lists: [...ordered, ...orphans].map(list =>
        listService.serialize(list, derivedOrder.get(list._id.toString()))
      ),
      cards: await cardService.serializeMany(cards),
      revision: board.revision
    };
  },

  async update(
    actor: Actor,
    board: BoardDocument,
    input: UpdateBoardInput,
    level: BoardAccessLevel
  ) {
    const patch: Record<string, unknown> = {};
    if (input.settings !== undefined) {
      // Who may comment or join is the owner's call, like visibility.
      if (level !== 'owner') {
        throw new ApiError(403, ErrorCodes.FORBIDDEN, 'Only the board owner can change board settings');
      }
      for (const [key, value] of Object.entries(input.settings)) {
        if (value !== undefined) patch[`settings.${key}`] = value;
      }
    }
    if (input.name !== undefined) patch.name = input.name;
    if (input.description !== undefined) patch.description = input.description;
    // The DTO refuses both at once. A colour (or "default") drops any photo;
    // a photo sets the URL from the stored record, never from the client.
    if (input.backgroundMediaId !== undefined) {
      if (input.backgroundMediaId === null) {
        patch.backgroundMediaId = null;
        patch.background = 'default';
      } else {
        const media = await resolveBackgroundMedia(board, input.backgroundMediaId);
        patch.backgroundMediaId = media._id;
        patch.background = media.url;
      }
    } else if (input.background !== undefined) {
      patch.background = input.background;
      patch.backgroundMediaId = null;
    }
    if (input.labels !== undefined) patch.labels = input.labels;
    if (input.archivedAt !== undefined) {
      patch.archivedAt = input.archivedAt ? new Date(input.archivedAt) : null;
    }
    if (input.listOrder !== undefined) {
      patch.listOrder = input.listOrder.map(id => new Types.ObjectId(id));
    }

    if (Object.keys(patch).length === 0) {
      const current = await boardRepository.findById(board._id.toString());
      return await serializeBoard(toRow(current!, level));
    }

    const result = await withProductTransaction(async session => {
      // Compare-and-set: the revision check is part of the write, so a concurrent change
      // (a new list, say) cannot be overwritten by a patch built on an older board.
      await bumpBoardRevision(board._id, input.expectedRevision, session);
      await boardRepository.update(board._id.toString(), patch, false, session);
      const updated = await boardRepository.findById(board._id.toString(), session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'board.updated',
        targetType: 'board',
        targetId: board._id.toString(),
        metadata: {
          fields: Object.keys(patch),
          name: updated!.name,
          ...(input.name !== undefined && input.name !== board.name
            ? {before: {name: board.name}}
            : {})
        },
        revision: updated!.revision
      });

      return {updated: updated!, activity};
    });

    const serialized = await serializeBoard(toRow(result.updated, level));
    return serialized;
  },

  /**
   * Owner-only, enforced by the route. A slug is minted the first time a board
   * goes public and then kept, so re-publishing restores the links people already
   * have instead of orphaning them. The read path ignores the slug unless
   * visibility is still 'public', which is what revokes them.
   */
  async setVisibility(
    actor: Actor,
    board: BoardDocument,
    visibility: BoardVisibility,
    expectedRevision?: number
  ) {

    if (visibility === 'workspace' && !board.workspaceId) {
      throw new ApiError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'This board is not in a workspace, so it cannot be shared with one'
      );
    }

    const patch: Record<string, unknown> = {visibility};
    if (visibility === 'public' && !board.publicSlug) {
      patch.publicSlug = await allocatePublicSlug();
    }

    const result = await withProductTransaction(async session => {
      await bumpBoardRevision(board._id, expectedRevision, session);
      await boardRepository.update(board._id.toString(), patch, false, session);
      const updated = await boardRepository.findById(board._id.toString(), session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'board.visibility_changed',
        targetType: 'board',
        targetId: board._id.toString(),
        metadata: {from: board.visibility, to: visibility},
        revision: updated!.revision
      });

      return {updated: updated!, activity};
    });

    const serialized = await serializeBoard(toRow(result.updated, 'owner'));
    return serialized;
  },

  async remove(actor: Actor, board: BoardDocument) {
    // Owner-only: the route already enforces this, but the service checks too
    // so a direct call cannot bypass it.
    if (!board.ownerId.equals(actor.actorId)) {
      throw new ApiError(403, ErrorCodes.FORBIDDEN, 'Only the board owner can do that');
    }

    const files = await mediaRepository.listForBoards([board._id]);
    const result = await withProductTransaction(async session => {
      await boardCollaboratorRepository.deleteForBoard(board._id, session);
      await listRepository.deleteForBoard(board._id, session);
      await cardRepository.deleteForBoard(board._id, session);
      await mediaRepository.deleteForBoard(board._id, session);
      await activityLogRepository.deleteForBoard(board._id, session);
      await boardRepository.delete(board._id.toString(), session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'board.deleted',
        targetType: 'board',
        targetId: board._id.toString(),
        metadata: {name: board.name},
        revision: board.revision
      });

      return {activity};
    });

    await mentionRepository.deleteForBoard(board._id);
    await notificationRepository.deleteForBoard(board._id);
    await destroyMediaAssets(files);
    logger.info({boardId: board._id.toString()}, 'Board deleted');
    return {message: 'Board deleted'};
  },

  /**
   * Public-by-slug read. Still requires a signed-in user account, per the product
   * default. Reports the viewer's real level when they happen to own or
   * collaborate on the board, so the UI can enable editing.
   */
  async getPublicBySlug(actor: Actor, slug: string) {
    const board = await boardRepository.findByPublicSlug(slug);
    if (!board || !isPubliclyAddressable(board)) {
      throw new ApiError(404, ErrorCodes.BOARD_NOT_FOUND, 'Board not found');
    }

    const level = await getBoardAccessLevel(actor, board);
    return await serializeBoard(toRow(board, level));
  }
};
