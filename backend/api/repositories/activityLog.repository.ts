import {FilterQuery, Types} from 'mongoose';
import {ActivityLogDocument, ActivityLogModel} from '../models/ActivityLog.model';
import {ActivityActionType, ActivityTargetType} from '../constants/product';
import {ProductSession} from '../utils/transaction';

type CreateActivityInput = {
  boardId: Types.ObjectId;
  userId: Types.ObjectId;
  actionType: ActivityActionType;
  targetType: ActivityTargetType;
  targetId?: string | null;
  metadata?: Record<string, unknown>;
  revision: number;
};

export const activityLogRepository = {
  /**
   * Takes the caller's transaction session so the entry lands or vanishes with
   * the change it describes.
   */
  create: (data: CreateActivityInput, session?: ProductSession) =>
    ActivityLogModel.create(
      [{...data, targetId: data.targetId ?? null, metadata: data.metadata ?? {}}],
      {session}
    ).then(([created]) => created),

  listByBoard: (
    boardId: Types.ObjectId,
    options: {skip: number; limit: number; actionType?: string; targetId?: string}
  ) => {
    const filter: FilterQuery<ActivityLogDocument> = {boardId};
    if (options.actionType) {
      filter.actionType = options.actionType as ActivityActionType;
    }
    if (options.targetId) filter.targetId = options.targetId;
    return ActivityLogModel.find(filter)
      .sort({createdAt: -1, _id: -1})
      .skip(options.skip)
      .limit(options.limit)
      .exec();
  },

  /**
   * Returns activity entries with revision > since, oldest first, capped at 50.
   * Used by the polling endpoint to stream new events since the client's cursor.
   */
  listSince: (boardId: Types.ObjectId, since: number) =>
    ActivityLogModel.find({boardId, revision: {$gt: since}})
      .sort({revision: 1, createdAt: 1})
      .limit(50)
      .exec(),

  /** Who made and changed these cards, oldest first. */
  listCardEdits: (boardId: Types.ObjectId, cardIds: string[]) =>
    ActivityLogModel.find({
      boardId,
      targetId: {$in: cardIds},
      actionType: {$in: ['card.created', 'card.updated', 'card.status_changed', 'card.assigned', 'card.archived']}
    })
      .sort({createdAt: 1})
      .select('userId actionType targetId createdAt metadata.fields')
      .lean<ActivityLogDocument[]>()
      .exec(),

  deleteForBoard: (boardId: Types.ObjectId, session?: ProductSession) =>
    ActivityLogModel.deleteMany({boardId}, {session}).exec(),

  deleteForBoards: (boardIds: Types.ObjectId[], session?: ProductSession) =>
    ActivityLogModel.deleteMany({boardId: {$in: boardIds}}, {session}).exec()
};
