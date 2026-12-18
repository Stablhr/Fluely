import {Types} from 'mongoose';
import {env} from '../config/env';
import {notificationRepository} from '../repositories/notification.repository';
import {userRepository} from '../repositories/user.repository';
import {boardRepository} from '../repositories/board.repository';
import {cardRepository} from '../repositories/card.repository';
import {listRepository} from '../repositories/list.repository';
import {emailService} from './email.service';
import {boardInvitationEmailTemplate} from '../templates/boardInvitationEmail';
import {boardInvitationResponseEmailTemplate} from '../templates/boardInvitationResponseEmail';
import {mentionEmailTemplate} from '../templates/mentionEmail';
import {resolvePreferences} from '../utils/preferences';
import {Actor} from '../utils/actor';
import {ApiError} from '../utils/error';
import {ErrorCodes} from '../constants/errorCodes';
import {NotificationType} from '../constants/product';
import {logger} from '../logging/logger';

function displayName(user: {firstName: string; lastName: string} | null | undefined) {
  return user ? `${user.firstName} ${user.lastName}`.trim() : '';
}

/**
 * Emails ride along with in-app notifications but never gate them: SMTP is an
 * env-dependent extra (often unset in dev), so a transport failure is logged
 * and swallowed — the invitation itself already succeeded by this point.
 */
async function sendBestEffortEmail(params: {
  to: string;
  subject: string;
  text: string;
  html: string;
  what: string;
}) {
  try {
    await emailService.sendEmail({
      to: params.to,
      subject: params.subject,
      text: params.text,
      html: params.html
    });
  } catch (err) {
    logger.warn({err, to: params.to}, `Could not send ${params.what} email`);
  }
}

export const notificationService = {
  /** The signed-in person's notifications: recent items plus the badge count. */
  async list(actor: Actor) {
    const [rows, unreadCount] = await Promise.all([
      notificationRepository.listForUser(actor.actorId),
      notificationRepository.countUnread(actor.actorId)
    ]);

    // Keyed lookups rather than index arithmetic: $in queries come back in
    // Mongo's order, so positional zipping could credit one board's name to
    // another notification.
    const boardIds = [...new Set(rows.flatMap(row => (row.boardId ? [row.boardId.toString()] : [])))];
    const actorIds = [...new Set(rows.map(row => row.actorId.toString()))];
    const cardIds = [...new Set(rows.map(row => row.cardId?.toString()).filter(Boolean))] as string[];
    const toIds = (ids: string[]) => ids.map(id => new Types.ObjectId(id));
    const [boards, actors, cards] = await Promise.all([
      boardRepository.listByIds(toIds(boardIds)),
      userRepository.findNamesByIds(toIds(actorIds)),
      cardRepository.findSummariesByIds(toIds(cardIds))
    ]);
    const boardById = new Map(boards.map(board => [board._id.toString(), board]));
    const actorNames = new Map(actors.map(actor => [actor._id.toString(), actor]));
    const actorById = new Map(actorIds.map(id => [id, displayName(actorNames.get(id) ?? null)]));

    // A card only counts for a notification on the board it still lives on.
    const boardOfNotification = new Map(rows.flatMap(row => (row.cardId && row.boardId ? [[row.cardId.toString(), row.boardId.toString()]] : [])));
    const liveCards = cards.filter(card => boardOfNotification.get(card._id.toString()) === card.boardId.toString());
    const lists = await listRepository.findNamesByIds(liveCards.map(card => card.listId));
    const listNameById = new Map(lists.map(list => [list._id.toString(), list.name]));
    const cardById = new Map(
      liveCards.map(card => [
        card._id.toString(),
        {title: card.title, listId: card.listId.toString(), listName: listNameById.get(card.listId.toString()) ?? ''}
      ])
    );

    return {
      unreadCount,
      notifications: rows.map(row => {
        const card = row.cardId ? cardById.get(row.cardId.toString()) : null;
        return {
          id: row._id.toString(),
          type: row.type,
          boardId: row.boardId?.toString() ?? null,
          postId: row.postId ?? null,
          collaboratorId: row.collaboratorId?.toString() ?? null,
          cardId: row.cardId?.toString() ?? null,
          commentId: row.commentId ?? null,
          snippet: row.snippet ?? null,
          listName: card?.listName ?? '',
          cardTitle: card?.title ?? '',
          boardName: row.boardId ? boardById.get(row.boardId.toString())?.name ?? '' : '',
          actorName: actorById.get(row.actorId.toString()) ?? '',
          read: row.read,
          readAt: row.readAt,
          createdAt: row.createdAt
        };
      })
    };
  },

  async markRead(actor: Actor, notificationId: string) {
    const result = await notificationRepository.markRead(notificationId, actor.actorId);
    if (result.matchedCount === 0) {
      // Either the id is bad or it belongs to somebody else; the caller learns
      // nothing about which.
      throw new ApiError(404, ErrorCodes.NOT_FOUND, 'Notification not found');
    }
    return {message: 'Notification marked as read'};
  },

  async delete(actor: Actor, notificationId: string) {
    const result = await notificationRepository.deleteOne(notificationId, actor.actorId);
    if (result.deletedCount === 0) {
      // Either the id is bad or it belongs to somebody else; the caller learns
      // nothing about which.
      throw new ApiError(404, ErrorCodes.NOT_FOUND, 'Notification not found');
    }
    return {message: 'Notification deleted'};
  },
  async markAllRead(actor: Actor) {
    await notificationRepository.markAllRead(actor.actorId);
    return {message: 'All notifications marked as read'};
  },

  /**
   * Invitee-side: the "you were invited" card. A re-invite retires the stale
   * card first so repeats never stack.
   */
  /** Tells the post's author that a platform gave up on it for good. In-app only. */
  async notifyPostFailed(params: {
    userId: Types.ObjectId;
    postId: string;
    title: string;
    platformLabel: string;
  }) {
    const title = params.title.trim() || 'A post';
    await notificationRepository.create({
      userId: params.userId,
      type: 'post_failed',
      actorId: params.userId,
      postId: params.postId,
      snippet: `"${title}" could not be published to ${params.platformLabel}`.slice(0, 200)
    });
  },

  async notifyInvitationSent(params: {
    inviteeId: Types.ObjectId;
    invitee: {firstName: string; lastName: string; email: string};
    inviterId: Types.ObjectId;
    boardId: Types.ObjectId;
    collaboratorId: Types.ObjectId;
    boardName: string;
    role: 'editor' | 'viewer';
    token?: string;
    expiresAt?: Date;
  }) {
    const inviter = await userRepository.findById(params.inviterId.toString());
    const inviterName = displayName(inviter) || 'Someone';

    await notificationRepository.deleteInvitationsForBoard(
      params.inviteeId,
      params.boardId
    );
    await notificationRepository.create({
      userId: params.inviteeId,
      type: 'board_invitation',
      actorId: params.inviterId,
      boardId: params.boardId,
      collaboratorId: params.collaboratorId
    });

    const acceptUrl = params.token
      ? `${env.FRONTEND_URL}/invite?token=${encodeURIComponent(params.token)}`
      : `${env.FRONTEND_URL}/boards`;
    const template = boardInvitationEmailTemplate({
      recipientName: params.invitee.firstName,
      inviterName,
      boardName: params.boardName,
      role: params.role,
      acceptUrl,
      expiresAt: params.expiresAt ?? new Date(Date.now() + 7 * 24 * 60 * 60 * 1000)
    });
    await sendBestEffortEmail({
      to: params.invitee.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
      what: 'board invitation'
    });
  },

  /** Email-only invite to an address with no account: the link signs them up, then opens the invite. */
  async notifyEmailInviteSent(params: {
    email: string;
    inviterId: Types.ObjectId;
    boardName: string;
    role: 'editor' | 'viewer';
    token: string;
    expiresAt: Date;
  }) {
    const inviter = await userRepository.findById(params.inviterId.toString());
    const invitePath = `/invite?token=${encodeURIComponent(params.token)}`;
    const template = boardInvitationEmailTemplate({
      inviterName: displayName(inviter) || 'Someone',
      boardName: params.boardName,
      role: params.role,
      acceptUrl:
        `${env.FRONTEND_URL}/sign-up?email=${encodeURIComponent(params.email)}` +
        `&redirect=${encodeURIComponent(invitePath)}`,
      expiresAt: params.expiresAt,
      newAccount: true
    });
    await sendBestEffortEmail({
      to: params.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
      what: 'board invitation'
    });
  },

  /** Inviter-side: what happened to the invitation they sent. */
  async notifyInvitationAnswered(params: {
    inviterId: Types.ObjectId;
    inviteeId: Types.ObjectId;
    boardId: Types.ObjectId;
    collaboratorId: Types.ObjectId;
    boardName: string;
    decision: 'accepted' | 'declined';
  }) {
    const invitee = await userRepository.findById(params.inviteeId.toString());
    const inviteeName = displayName(invitee) || 'Someone';

    const type: NotificationType =
      params.decision === 'accepted' ? 'board_invitation_accepted' : 'board_invitation_declined';

    // Both the in-app card and the email go to the inviter, and each honours
    // the inviter's `invitationResponses` switch for that channel.
    const inviter = await userRepository.findById(params.inviterId.toString());
    const prefs = resolvePreferences(inviter?.preferences);

    if (prefs.notifications.inApp.invitationResponses) {
      await notificationRepository.create({
        userId: params.inviterId,
        type,
        actorId: params.inviteeId,
        boardId: params.boardId,
        collaboratorId: params.collaboratorId
      });
    }

    if (!inviter?.email || !prefs.notifications.email.invitationResponses) return;
    const template = boardInvitationResponseEmailTemplate({
      recipientName: displayName(inviter),
      inviteeName,
      boardName: params.boardName,
      decision: params.decision
    });
    await sendBestEffortEmail({
      to: inviter.email,
      subject: template.subject,
      text: template.text,
      html: template.html,
      what: 'invitation response'
    });
  },

  /**
   * Mention-side: one notification per mentioned user per comment. Dedup and
   * self-exclusion happen in the caller; this just persists + (best-effort)
   * emails. `mentionedUserIds` must already be validated as board members.
   */
  async notifyMention(params: {
    mentionedUserIds: string[];
    actorId: Types.ObjectId;
    boardId: Types.ObjectId;
    cardId: Types.ObjectId;
    commentId: string;
    snippet: string;
    boardName: string;
  }) {
    const actor = await userRepository.findById(params.actorId.toString());
    const actorName = displayName(actor) || 'Someone';
    const snippet = params.snippet.slice(0, 100);

    await Promise.all(
      params.mentionedUserIds.map(async (mentionedUserId) => {
        // Skip self-mentions.
        if (mentionedUserId === params.actorId.toString()) return;

        const recipient = await userRepository.findById(mentionedUserId);
        const prefs = resolvePreferences(recipient?.preferences);

        if (prefs.notifications.inApp.mentions) {
          await notificationRepository.create({
            userId: new Types.ObjectId(mentionedUserId),
            type: 'mention',
            actorId: params.actorId,
            boardId: params.boardId,
            cardId: params.cardId,
            commentId: params.commentId,
            snippet
          });
        }

        if (recipient?.email && prefs.notifications.email.mentions) {
          const template = mentionEmailTemplate({
            recipientName: recipient.firstName,
            actorName,
            boardName: params.boardName,
            snippet,
            boardUrl: `${env.FRONTEND_URL}/boards/${params.boardId.toString()}`
          });
          await sendBestEffortEmail({
            to: recipient.email,
            subject: template.subject,
            text: template.text,
            html: template.html,
            what: 'mention'
          });
        }
      })
    );

    return {actorName};
  }
};

