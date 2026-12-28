import {Types} from 'mongoose';
import {boardCollaboratorRepository} from '../repositories/boardCollaborator.repository';
import {notificationRepository} from '../repositories/notification.repository';
import {userRepository} from '../repositories/user.repository';
import {boardRepository} from '../repositories/board.repository';
import {ApiError} from '../utils/error';
import {ErrorCodes} from '../constants/errorCodes';
import {Actor} from '../utils/actor';
import {BoardDocument} from '../models/Board.model';
import {CollaboratorRole, CollaboratorStatus} from '../constants/product';
import {notificationService} from './notification.service';
import {activityService} from './activity.service';
import {assertCanAddPerson} from './plan.service';
import {bumpBoardRevision} from './boardRevision';
import {withProductTransaction, ProductSession} from '../utils/transaction';
import {createSecureToken, hashToken} from '../utils/crypto';
import {env} from '../config/env';
import {logger} from '../logging/logger';
import {boardInvitationEmailTemplate} from '../templates/boardInvitationEmail';
import {BoardEmailInviteDocument, BoardEmailInviteModel} from '../models/BoardEmailInvite.model';

const INVITE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
/** Invites to addresses with no account, per person per day: they email strangers from our sender. */
export const EMAIL_INVITES_PER_DAY = 20;

/** An email-only invite, shaped like a pending collaborator for the share list. */
function serializeEmailInvite(row: BoardEmailInviteDocument) {
  return {
    id: row._id.toString(),
    userId: '',
    role: row.role,
    status: 'pending',
    invitedBy: row.invitedBy.toString(),
    invitedAt: row.invitedAt,
    respondedAt: null,
    firstName: '',
    lastName: '',
    email: row.email,
    username: undefined,
    avatarUrl: null
  };
}

/** Owner invites an address with no account: store it by email and send a sign-up link. */
async function inviteByEmail(actor: Actor, board: BoardDocument, email: string, role: CollaboratorRole) {
  await assertCanAddPerson(board.ownerId, email.toLowerCase());
  // shortcut: counts invites still stored, so invite-then-cancel slips past it (the 120/15 min action
  // limit still applies); keep a separate send log if abuse shows up.
  const sentToday = await BoardEmailInviteModel.countDocuments({
    invitedBy: actor.actorId,
    invitedAt: {$gt: new Date(Date.now() - 24 * 60 * 60 * 1000)}
  }).exec();
  if (sentToday >= EMAIL_INVITES_PER_DAY) {
    throw new ApiError(
      429,
      ErrorCodes.RATE_LIMIT_EXCEEDED,
      'You have invited a lot of new people today. Try again tomorrow, or invite people who already have an account.'
    );
  }
  const token = createSecureToken();
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS);
  // A re-invite replaces the old one, so it also works as "resend".
  const row = await BoardEmailInviteModel.findOneAndUpdate(
    {boardId: board._id, email: email.toLowerCase()},
    {$set: {role, invitedBy: actor.actorId, invitedAt: new Date(), inviteTokenHash: hashToken(token), expiresAt}},
    {upsert: true, new: true}
  ).exec();
  logger.info({boardId: board._id.toString(), role}, 'Board invitation sent to an address with no account');
  await notificationService.notifyEmailInviteSent({
    email: row.email,
    inviterId: actor.actorId,
    boardName: board.name,
    role,
    token,
    expiresAt
  });
  return serializeEmailInvite(row);
}

type Person = {
  firstName: string;
  lastName: string;
  email: string;
  username?: string;
  avatarUrl?: string | null;
};

function serializeCollaborator(
  row: {
    _id: Types.ObjectId;
    userId: Types.ObjectId;
    role: string;
    status: string;
    invitedBy: Types.ObjectId;
    invitedAt: Date;
    respondedAt: Date | null;
  },
  person: Person | null | undefined
) {
  return {
    id: row._id.toString(),
    userId: row.userId.toString(),
    role: row.role,
    status: row.status,
    invitedBy: row.invitedBy.toString(),
    invitedAt: row.invitedAt,
    respondedAt: row.respondedAt,
    firstName: person?.firstName ?? '',
    lastName: person?.lastName ?? '',
    email: person?.email ?? '',
    username: person?.username,
    avatarUrl: person?.avatarUrl ?? null,
  };
}

async function findRowOrThrow(
  board: BoardDocument,
  collaboratorId: string,
  session?: ProductSession
) {
  if (!Types.ObjectId.isValid(collaboratorId)) {
    throw new ApiError(
      400,
      ErrorCodes.VALIDATION_ERROR,
      'collaboratorId must be a valid ObjectId'
    );
  }
  const row = await boardCollaboratorRepository.findByIdForBoard(
    collaboratorId,
    board._id,
    session
  );
  if (!row) {
    throw new ApiError(404, ErrorCodes.COLLABORATOR_NOT_FOUND, 'Collaborator not found');
  }
  return row;
}

/**
 * Deletes a membership and logs it as `collaborator.removed`, which also tells
 * the person's other open tabs to drop the board. `left` marks a self-removal.
 */
async function deleteRow(
  actor: Actor,
  board: BoardDocument,
  row: {_id: Types.ObjectId; userId: Types.ObjectId; role: string},
  session: ProductSession,
  left = false
) {
  if (row.userId.equals(board.ownerId)) {
    throw new ApiError(
      400,
      ErrorCodes.CANNOT_MODIFY_OWNER,
      'The owner cannot be removed from their own board'
    );
  }

  await boardCollaboratorRepository.delete(row._id.toString(), session);

  const person = await userRepository.findById(row.userId.toString());
  await activityService.log(session, {
    boardId: board._id,
    actor,
    actionType: 'collaborator.removed',
    targetType: 'collaborator',
    targetId: row._id.toString(),
    metadata: {
      userId: row.userId.toString(),
      email: person?.email ?? '',
      role: row.role,
      ...(left ? {left: true} : {})
    },
    revision: board.revision
  });
  // withProductTransaction needs a value back.
  return row;
}

export const boardCollaboratorService = {
  /**
   * Anyone who can read the board. Only the owner sees invitations and email
   * addresses: a public board is readable by every signed-in user.
   */
  async list(board: BoardDocument, actor: Actor) {
    const isOwner = board.ownerId.equals(actor.actorId);
    const rows = (await boardCollaboratorRepository.listForBoard(board._id)).filter(
      row => isOwner || row.status === 'accepted'
    );
    const people = await userRepository.findByIds(rows.map(row => row.userId));
    const personById = new Map(people.map(person => [person._id.toString(), person]));
    const collaborators = rows.map(row => {
      const collaborator = serializeCollaborator(row, personById.get(row.userId.toString()) ?? null);
      return isOwner ? collaborator : {...collaborator, email: ''};
    });
    if (!isOwner) return collaborators;
    const emailInvites = await BoardEmailInviteModel.find({boardId: board._id, expiresAt: {$gt: new Date()}}).exec();
    return [...collaborators, ...emailInvites.map(serializeEmailInvite)];
  },

  /**
   * Owner-only. A re-invite replaces the existing row and resets it to pending,
   * so somebody who previously declined can be invited again.
   */
  async invite(
    actor: Actor,
    board: BoardDocument,
    email: string,
    role: CollaboratorRole
  ) {
    const invitee = await userRepository.findByEmail(email);
    if (!invitee) return inviteByEmail(actor, board, email, role);

    if (invitee._id.equals(board.ownerId)) {
      throw new ApiError(400, ErrorCodes.CANNOT_INVITE_SELF, 'You already own this board');
    }

    const existing = await boardCollaboratorRepository.find(board._id, invitee._id);
    if (existing && existing.status === 'accepted') {
      throw new ApiError(
        409,
        ErrorCodes.COLLABORATOR_EXISTS,
        'That person already has access to this board'
      );
    }
    const stillPending = existing?.status === 'pending' && !(existing.expiresAt && existing.expiresAt < new Date());
    if (stillPending) {
      throw new ApiError(
        409,
        ErrorCodes.COLLABORATOR_EXISTS,
        'An invitation is already pending for this person'
      );
    }
    await assertCanAddPerson(board.ownerId, invitee._id);

    const token = createSecureToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    const result = await withProductTransaction(async session => {
      const fields = {
        role,
        status: 'pending' as const,
        invitedBy: actor.actorId,
        inviteTokenHash: tokenHash,
        expiresAt
      };
      // One row per board and person (unique index): a declined or expired
      // invitation is reopened rather than duplicated.
      let row;
      if (existing) {
        await boardCollaboratorRepository.update(
          existing._id.toString(),
          {...fields, invitedAt: new Date(), respondedAt: null},
          session
        );
        row = Object.assign(existing, fields);
      } else {
        row = await boardCollaboratorRepository.create(
          {boardId: board._id, userId: invitee._id, ...fields},
          session
        );
      }

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'collaborator.invited',
        targetType: 'collaborator',
        targetId: row._id.toString(),
        metadata: {email, role, userId: invitee._id.toString()},
        revision: board.revision
      });

      return {row, activity, token};
    });

    logger.info(
      {boardId: board._id.toString(), userId: invitee._id.toString(), role},
      'Board invitation sent'
    );

    await notificationService.notifyInvitationSent({
      inviteeId: invitee._id,
      invitee: {
        firstName: invitee.firstName,
        lastName: invitee.lastName,
        email: invitee.email
      },
      inviterId: actor.actorId,
      boardId: board._id,
      collaboratorId: result.row._id,
      boardName: board.name,
      role,
      token: result.token,
      expiresAt
    });

    return serializeCollaborator(result.row, invitee);
  },

  /** Owner-only. */
  async setRole(
    actor: Actor,
    board: BoardDocument,
    collaboratorId: string,
    role: CollaboratorRole
  ) {
    if (Types.ObjectId.isValid(collaboratorId)) {
      const emailInvite = await BoardEmailInviteModel.updateOne({_id: collaboratorId, boardId: board._id}, {role}).exec();
      if (emailInvite.matchedCount) return {id: collaboratorId, userId: '', role};
    }
    const result = await withProductTransaction(async session => {
      const row = await findRowOrThrow(board, collaboratorId, session);

      if (row.userId.equals(board.ownerId)) {
        throw new ApiError(
          400,
          ErrorCodes.CANNOT_MODIFY_OWNER,
          "The owner's role cannot be changed"
        );
      }

      await boardCollaboratorRepository.setRole(row._id.toString(), role, session);

      const activity = await activityService.log(session, {
        boardId: board._id,
        actor,
        actionType: 'collaborator.role_changed',
        targetType: 'collaborator',
        targetId: row._id.toString(),
        metadata: {
          userId: row.userId.toString(),
          from: row.role,
          to: role
        },
        revision: board.revision
      });

      return {row, activity};
    });

    return {id: result.row._id.toString(), userId: result.row.userId.toString(), role};
  },

  /** Owner-only. */
  async remove(actor: Actor, board: BoardDocument, collaboratorId: string) {
    if (Types.ObjectId.isValid(collaboratorId)) {
      const emailInvite = await BoardEmailInviteModel.deleteOne({_id: collaboratorId, boardId: board._id}).exec();
      if (emailInvite.deletedCount) return {message: 'Invitation cancelled'};
    }
    await withProductTransaction(async session => {
      const row = await findRowOrThrow(board, collaboratorId, session);
      return deleteRow(actor, board, row, session);
    });
    return {message: 'Collaborator removed'};
  },

  /**
   * The caller removes themselves. Access through a shared workspace or a
   * public board is not a membership, so there is nothing to leave.
   */
  async leave(actor: Actor, board: BoardDocument) {
    await withProductTransaction(async session => {
      if (board.ownerId.equals(actor.actorId)) {
        throw new ApiError(
          400,
          ErrorCodes.CANNOT_MODIFY_OWNER,
          'The owner cannot leave their own board'
        );
      }
      const row = await boardCollaboratorRepository.find(board._id, actor.actorId, session);
      if (!row || row.status !== 'accepted') {
        throw new ApiError(404, ErrorCodes.COLLABORATOR_NOT_FOUND, 'You are not a member of this board');
      }
      return deleteRow(actor, board, row, session, true);
    });
    return {message: 'You left the board'};
  },

  /**
   * The invitee answers their own invitation. The lookup is scoped to the
   * authenticated user, so one person can never accept an invitation addressed
   * to somebody else.
   */
  async respond(actor: Actor, collaboratorId: string, decision: CollaboratorStatus) {
    if (!Types.ObjectId.isValid(collaboratorId)) {
      throw new ApiError(
        400,
        ErrorCodes.VALIDATION_ERROR,
        'collaboratorId must be a valid ObjectId'
      );
    }

    const result = await withProductTransaction(async session => {
      const row = await boardCollaboratorRepository.findByIdForUser(
        collaboratorId,
        actor.actorId,
        session
      );
      if (!row) {
        throw new ApiError(404, ErrorCodes.COLLABORATOR_NOT_FOUND, 'Invitation not found');
      }

      if (row.status !== 'pending') {
        throw new ApiError(
          409,
          ErrorCodes.VALIDATION_ERROR,
          `This invitation was already ${row.status}`
        );
      }
      if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
        await boardCollaboratorRepository.setStatus(row._id.toString(), 'expired', new Date(), session);
        return {row, activity: null, expired: true};
      }

      await boardCollaboratorRepository.setStatus(
        row._id.toString(),
        decision,
        new Date(),
        session
      );

      // A decline grants no access and changes no board state worth an audit
      // line; an acceptance does both, and bumps the board revision so the
      // activity entry gets a cursor the poll can find.
      let activity = null;
      if (decision === 'accepted') {
        const revision = await bumpBoardRevision(row.boardId, undefined, session);
        activity = await activityService.log(session, {
          boardId: row.boardId,
          actor,
          actionType: 'collaborator.accepted',
          targetType: 'collaborator',
          targetId: row._id.toString(),
          metadata: {
            userId: actor.actorId.toString(),
            role: row.role
          },
          revision
        });
      }

      return {row, activity, expired: false};
    });
    // After the transaction, so the row stays marked expired.
    if (result.expired) {
      throw new ApiError(410, ErrorCodes.INVITATION_EXPIRED, 'This invitation has expired');
    }

    const board = await boardRepository.findById(result.row.boardId.toString());
    logger.info(
      {boardId: result.row.boardId.toString(), userId: actor.actorId.toString(), decision},
      'Board invitation answered'
    );

    // The invitee's "you were invited" card has served its purpose — it is
    // deleted so no stale Accept/Decline row can survive the answer — and the
    // inviter now learns what happened. Emails are best-effort inside.
    await notificationRepository.deleteByCollaboratorId(result.row._id);
    await notificationService.notifyInvitationAnswered({
      inviterId: result.row.invitedBy,
      inviteeId: actor.actorId,
      boardId: result.row.boardId,
      collaboratorId: result.row._id,
      boardName: board?.name ?? '',
      decision: decision === 'declined' ? 'declined' : 'accepted'
    });

    

    return {
      id: result.row._id.toString(),
      boardId: result.row.boardId.toString(),
      boardName: board?.name ?? '',
      role: result.row.role,
      status: decision
    };
  },

  /** Owner-only: regenerate the invite token and resend the email. */
  async resend(
    actor: Actor,
    board: BoardDocument,
    collaboratorId: string
  ) {
    const row = await findRowOrThrow(board, collaboratorId);
    if (row.status !== 'pending') {
      throw new ApiError(400, ErrorCodes.VALIDATION_ERROR, 'Only pending invitations can be resent');
    }
    // Rate limit: at most once per minute.
    const since = Date.now() - row.invitedAt.getTime();
    if (since < 60 * 1000) {
      throw new ApiError(429, ErrorCodes.RATE_LIMIT_EXCEEDED, 'Please wait before resending');
    }
    await assertCanAddPerson(board.ownerId, row.userId);

    const invitee = await userRepository.findById(row.userId.toString());
    if (!invitee) {
      throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Invitee no longer exists');
    }

    const token = createSecureToken();
    const tokenHash = hashToken(token);
    const expiresAt = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);

    await boardCollaboratorRepository.update(
      row._id.toString(),
      {
        inviteTokenHash: tokenHash,
        expiresAt,
        invitedAt: new Date(),
        invitedBy: actor.actorId
      }
    );

    const inviter = await userRepository.findById(actor.actorId.toString());
    const inviterName = inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : 'Someone';

    const template = boardInvitationEmailTemplate({
      recipientName: invitee.firstName,
      inviterName,
      boardName: board.name,
      role: row.role as 'editor' | 'viewer',
      acceptUrl: `${env.FRONTEND_URL}/invite?token=${encodeURIComponent(token)}`,
      expiresAt
    });

    // Best-effort email.
    try {
      const {emailService} = await import('./email.service');
      await emailService.sendEmail({
        to: invitee.email,
        subject: template.subject,
        text: template.text,
        html: template.html
      });
    } catch (err) {
      logger.warn({err}, 'Could not resend invitation email');
    }

    await notificationRepository.deleteInvitationsForBoard(invitee._id, board._id);
    await notificationRepository.create({
      userId: invitee._id,
      type: 'board_invitation',
      actorId: actor.actorId,
      boardId: board._id,
      collaboratorId: row._id
    });

    return {message: 'Invitation resent'};
  },

  /** Invitations waiting on the signed-in person. */
  async listPendingForUser(actor: Actor) {
    const rows = await boardCollaboratorRepository.listPendingForUser(actor.actorId);
    const boards = await boardRepository.listByIds(rows.map(row => row.boardId));

    // Keyed lookups rather than index arithmetic: `listByIds` is a $in query, so
    // its result order is Mongo's to choose and need not match the order of
    // `rows`. Indexing the owners positionally could therefore attribute one
    // board's owner to a different invitation.
    const boardById = new Map(boards.map(board => [board._id.toString(), board]));
    const ownerNameByBoardId = new Map(
      await Promise.all(
        boards.map(async board => {
          const owner = await userRepository.findById(board.ownerId.toString());
          return [
            board._id.toString(),
            owner ? `${owner.firstName} ${owner.lastName}`.trim() : ''
          ] as const;
        })
      )
    );

    return rows.map(row => {
      const boardId = row.boardId.toString();
      return {
        id: row._id.toString(),
        boardId,
        boardName: boardById.get(boardId)?.name ?? '',
        role: row.role,
        invitedAt: row.invitedAt,
        invitedByName: ownerNameByBoardId.get(boardId) ?? ''
      };
    });
  },

  /**
   * Turns email-only invites for a newly verified address into normal pending
   * invitations, keeping their token so the emailed link opens them.
   */
  async claimEmailInvites(user: {_id: Types.ObjectId; email: string}) {
    const invites = await BoardEmailInviteModel.find({email: user.email.toLowerCase(), expiresAt: {$gt: new Date()}})
      .select('+inviteTokenHash')
      .exec();
    for (const invite of invites) {
      const board = await boardRepository.findById(invite.boardId.toString());
      const existing = board ? await boardCollaboratorRepository.find(invite.boardId, user._id) : null;
      if (board && !existing && !board.ownerId.equals(user._id)) {
        const row = await boardCollaboratorRepository.create({
          boardId: invite.boardId,
          userId: user._id,
          role: invite.role,
          invitedBy: invite.invitedBy,
          invitedAt: invite.invitedAt,
          inviteTokenHash: invite.inviteTokenHash,
          expiresAt: invite.expiresAt
        });
        await notificationRepository.create({
          userId: user._id,
          type: 'board_invitation',
          actorId: invite.invitedBy,
          boardId: invite.boardId,
          collaboratorId: row._id
        });
      }
      await invite.deleteOne();
    }
  },

  /** Look up an invitation by its (raw) token. Returns details for the
   *  acceptance screen, or throws a typed error for expired/used/invalid. */
  async getByToken(token: string) {
    const hash = hashToken(token);
    const row = await boardCollaboratorRepository.findByTokenHash(hash);
    if (!row) {
      throw new ApiError(404, ErrorCodes.INVITATION_NOT_FOUND, 'This invitation is invalid or has already been used');
    }
    if (row.status !== 'pending') {
      throw new ApiError(409, ErrorCodes.VALIDATION_ERROR, `This invitation was already ${row.status}`);
    }
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
      // Mark expired for clarity.
      await boardCollaboratorRepository.setStatus(row._id.toString(), 'expired', new Date());
      throw new ApiError(410, ErrorCodes.INVITATION_EXPIRED, 'This invitation has expired');
    }

    const board = await boardRepository.findById(row.boardId.toString());
    const inviter = await userRepository.findById(row.invitedBy.toString());
    const invitee = await userRepository.findById(row.userId.toString());

    return {
      id: row._id.toString(),
      boardId: row.boardId.toString(),
      boardName: board?.name ?? '',
      role: row.role,
      inviterName: inviter ? `${inviter.firstName} ${inviter.lastName}`.trim() : '',
      inviteeEmail: invitee?.email ?? '',
      expiresAt: row.expiresAt
    };
  },

  /** Accept or decline using a token. Handles wrong-account mismatch. */
  async respondByToken(token: string, actor: Actor, decision: CollaboratorStatus) {
    const hash = hashToken(token);
    const row = await boardCollaboratorRepository.findByTokenHash(hash);
    if (!row) {
      throw new ApiError(404, ErrorCodes.INVITATION_NOT_FOUND, 'This invitation is invalid or has already been used');
    }
    if (row.status !== 'pending') {
      throw new ApiError(409, ErrorCodes.VALIDATION_ERROR, `This invitation was already ${row.status}`);
    }
    if (row.expiresAt && row.expiresAt.getTime() < Date.now()) {
      await boardCollaboratorRepository.setStatus(row._id.toString(), 'expired', new Date());
      throw new ApiError(410, ErrorCodes.INVITATION_EXPIRED, 'This invitation has expired');
    }
    // Wrong-account guard: the signed-in user must be the invitee.
    if (!row.userId.equals(actor.actorId)) {
      throw new ApiError(
        403,
        ErrorCodes.FORBIDDEN,
        'This invitation was sent to a different account. Sign in with the invited email to accept it.'
      );
    }

    // Delegate to the existing respond flow by collaborator id.
    return boardCollaboratorService.respond(actor, row._id.toString(), decision);
  }
};
