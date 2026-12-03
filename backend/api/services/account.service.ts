import bcrypt from 'bcrypt';
import {Types} from 'mongoose';
import {userRepository} from '../repositories/user.repository';
import {boardRepository} from '../repositories/board.repository';
import {boardCollaboratorRepository} from '../repositories/boardCollaborator.repository';
import {listRepository} from '../repositories/list.repository';
import {cardRepository} from '../repositories/card.repository';
import {mediaRepository} from '../repositories/media.repository';
import {activityLogRepository} from '../repositories/activityLog.repository';
import {mentionRepository} from '../repositories/mention.repository';
import {notificationRepository} from '../repositories/notification.repository';
import {boardPresenceRepository} from '../repositories/boardPresence.repository';
import {workspaceRepository} from '../repositories/workspace.repository';
import {CLOUDINARY_FOLDERS} from '../config/cloudinary';
import {ApiError} from '../utils/error';
import {ErrorCodes} from '../constants/errorCodes';
import {CloudinaryResourceType} from '../constants/product';
import {withProductTransaction} from '../utils/transaction';
import {preferencePatchToSetFields, resolvePreferences} from '../utils/preferences';
import type {AccountPreferencesPatchInput} from '../dtos/product.dto';
import {logger} from '../logging/logger';
import {deleteFromCloudinary, uploadToCloudinary} from './cloudinary.service';

export type ProfilePatch = {
  displayName?: string | null;
  username?: string | null;
  jobTitle?: string | null;
  bio?: string | null;
  pronouns?: string | null;
  timezone?: string | null;
  accentColor?: string | null;
  avatarColor?: string | null;
  phone?: string | null;
  profileVisibility?: Record<string, 'me' | 'boards'> | null;
  preferences?: AccountPreferencesPatchInput;
};

function sanitizeText(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  // Collapse runs of spaces, keep line breaks. No tag stripping: it ate text like "I <3 cats >
  // dogs", and every place these show escapes them (React, and escapeHtml in emails).
  return value.replace(/[ \t]+/g, ' ').trim();
}

function toProfile(account: any) {
  return {
    id: account._id.toString(),
    email: account.email,
    firstName: account.firstName,
    lastName: account.lastName,
    username: account.username ?? null,
    avatarUrl: account.avatarUrl ?? null,
    avatarColor: account.avatarColor ?? null,
    displayName: account.displayName ?? null,
    jobTitle: account.jobTitle ?? null,
    bio: account.bio ?? null,
    pronouns: account.pronouns ?? null,
    timezone: account.timezone ?? null,
    accentColor: account.accentColor ?? null,
    phone: account.phone ?? null,
    profileVisibility: account.profileVisibility ?? null,
    preferences: resolvePreferences(account.preferences),
    createdAt: account.createdAt,
  };
}

async function sharesBoard(viewerId: Types.ObjectId, targetId: Types.ObjectId, boardId?: string): Promise<boolean> {
  if (viewerId.toString() === targetId.toString()) return true;
  // If a board context is provided, verify both have access to it.
  if (boardId) {
    const board = await boardRepository.findById(boardId);
    if (!board) return false;
    const vCollab = await boardCollaboratorRepository.find(board._id, viewerId);
    const tCollab = await boardCollaboratorRepository.find(board._id, targetId);
    const viewerIsOwner = board.ownerId.equals(viewerId);
    const targetIsOwner = board.ownerId.equals(targetId);
    const viewerAccess = viewerIsOwner || (vCollab?.status === 'accepted');
    const targetAccess = targetIsOwner || (tCollab?.status === 'accepted');
    return viewerAccess && targetAccess;
  }
  // No board context: check if they share any board. Scan boards owned by
  // either party and check whether the other is an accepted collaborator.
  const targetOwned = await boardRepository.listOwnedBy(targetId);
  for (const b of targetOwned) {
    const collab = await boardCollaboratorRepository.find(b._id, viewerId);
    if (collab?.status === 'accepted') return true;
  }
  const viewerOwned = await boardRepository.listOwnedBy(viewerId);
  for (const b of viewerOwned) {
    const collab = await boardCollaboratorRepository.find(b._id, targetId);
    if (collab?.status === 'accepted') return true;
  }
  return false;
}

/**
 * Profile pictures.
 *
 * Unlike board and card media, an avatar has no `MediaAttachment` row: it is a
 * single field on the account, so there is nothing to list, page, or share. It
 * lives under `fluely/avatars/<userId>` so one person's assets stay together,
 * and the account keeps the Cloudinary `public_id` precisely so replacing a
 * picture can destroy the asset it replaces rather than leaking it.
 */
/**
 * Central serializer for every user object that leaves the server to a client
 * that is not the account owner.
 *
 * Visibility is enforced here, never in the UI: a field whose visibility is not
 * `boards` is simply `null` in the payload. Missing visibility is treated as
 * `me` (fail closed). Only the account themself ever sees their own email and
 * phone, and `jobTitle`/`bio`/`pronouns`/`timezone` are only returned to people
 * who share a board with the account.
 */
export function serializePublicProfile(
  target: {
    _id?: unknown;
    id?: string;
    email?: string | null;
    firstName?: string | null;
    lastName?: string | null;
    displayName?: string | null;
    username?: string | null;
    avatarUrl?: string | null;
    avatarColor?: string | null;
    accentColor?: string | null;
    jobTitle?: string | null;
    bio?: string | null;
    pronouns?: string | null;
    timezone?: string | null;
    phone?: string | null;
    profileVisibility?: Record<string, 'me' | 'boards'> | null;
    createdAt?: unknown;
  },
  viewerId: string | null,
): {
  id: string;
  displayName: string | null;
  username: string | null;
  avatarUrl: string | null;
  avatarColor: string | null;
  accentColor: string | null;
  jobTitle: string | null;
  bio: string | null;
  pronouns: string | null;
  timezone: string | null;
  email: string | null;
  phone: string | null;
  createdAt: unknown;
} {
  const id = String(target._id ?? target.id ?? '');
  const isSelf = viewerId != null && id === String(viewerId);
  const visibility: Record<string, 'me' | 'boards'> = target.profileVisibility ?? {};
  const emailVis = visibility.email ?? 'me';
  const phoneVis = visibility.phone ?? 'me';
  const othersVis = visibility.others ?? 'me';
  const showEmail = isSelf || emailVis === 'boards';
  const showPhone = isSelf || phoneVis === 'boards';
  const showOthers = isSelf || othersVis !== 'me';
  const displayName =
    (target.displayName ??
      `${target.firstName ?? ''} ${target.lastName ?? ''}`.trim())
    || null;
  return {
    id,
    displayName,
    username: target.username ?? null,
    avatarUrl: target.avatarUrl ?? null,
    avatarColor: target.avatarColor ?? null,
    accentColor: target.accentColor ?? null,
    jobTitle: showOthers ? (target.jobTitle ?? null) : null,
    bio: showOthers ? (target.bio ?? null) : null,
    pronouns: showOthers ? (target.pronouns ?? null) : null,
    timezone: showOthers ? (target.timezone ?? null) : null,
    email: showEmail ? (target.email ?? null) : null,
    phone: showPhone ? (target.phone ?? null) : null,
    createdAt: target.createdAt,
  };
}

export const accountService = {
  async uploadAvatar(userId: Types.ObjectId, file: Express.Multer.File) {
    const existing = await userRepository.findById(userId.toString());
    if (!existing) {
      throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');
    }

    const result = await uploadToCloudinary(file.buffer, {
      folder: `${CLOUDINARY_FOLDERS.avatars}/${userId}`,
      resource_type: 'image',
      use_filename: true,
      unique_filename: true
    });

    try {
      await userRepository.setAvatar(
        userId.toString(),
        result.secure_url,
        result.public_id
      );
    } catch (error) {
      // The account still points at the old picture, so destroy what we just
      // pushed rather than leaving an unreferenced asset behind.
      await deleteFromCloudinary(result.public_id, 'image').catch(() => undefined);
      throw error;
    }

    // Only now is the old picture unreachable; best-effort, because a failed
    // destroy should not fail an otherwise successful upload.
    if (existing.avatarPublicId) {
      await deleteFromCloudinary(existing.avatarPublicId, 'image').catch(() => undefined);
    }

    return {avatarUrl: result.secure_url};
  },

  async removeAvatar(userId: Types.ObjectId) {
    const existing = await userRepository.findById(userId.toString());
    if (!existing) {
      throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');
    }
    if (!existing.avatarUrl) {
      return {avatarUrl: null};
    }

    // Destroy first: if Cloudinary is unreachable the fields still hold a
    // working URL and the request can simply be retried.
    if (existing.avatarPublicId) {
      await deleteFromCloudinary(existing.avatarPublicId, 'image');
    }

    await userRepository.clearAvatar(userId.toString());
    return {avatarUrl: null};
  },

  /** Full profile for the signed-in user. */
  async getProfile(userId: Types.ObjectId) {
    const account = await userRepository.findById(userId.toString());
    if (!account) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');
    return toProfile(account);
  },

  /** Live availability check for a username/handle. */
  async isUsernameAvailable(username: string, selfId: Types.ObjectId): Promise<boolean> {
    const existing = await userRepository.findByUsername(username);
    if (!existing) return true;
    return existing._id.toString() === selfId.toString();
  },

  /** Update editable profile fields. */
  async updateProfile(userId: Types.ObjectId, patch: ProfilePatch) {
    const existing = await userRepository.findById(userId.toString());
    if (!existing) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');

    const update: Record<string, unknown> = {};

    if (patch.displayName !== undefined) {
      const now = new Date();
      const last = existing.lastDisplayNameChangeAt;
      if (last && now.getTime() - last.getTime() < 24 * 60 * 60 * 1000) {
        throw new ApiError(429, ErrorCodes.RATE_LIMITED, 'Display name can only be changed once a day.');
      }
      update.displayName = sanitizeText(patch.displayName);
      update.lastDisplayNameChangeAt = now;
    }
    if (patch.jobTitle !== undefined) update.jobTitle = sanitizeText(patch.jobTitle) || null;
    if (patch.bio !== undefined) update.bio = sanitizeText(patch.bio) || null;
    if (patch.pronouns !== undefined) update.pronouns = sanitizeText(patch.pronouns) || null;
    if (patch.timezone !== undefined) update.timezone = patch.timezone;
    if (patch.accentColor !== undefined) update.accentColor = patch.accentColor;
    if (patch.avatarColor !== undefined) update.avatarColor = patch.avatarColor;
    if (patch.phone !== undefined) update.phone = sanitizeText(patch.phone) || null;
    if (patch.profileVisibility !== undefined) update.profileVisibility = patch.profileVisibility;

    if (patch.username !== undefined) {
      const now = new Date();
      const last = existing.lastUsernameChangeAt;
      if (last && now.getTime() - last.getTime() < 14 * 24 * 60 * 60 * 1000) {
        throw new ApiError(429, ErrorCodes.RATE_LIMITED, 'Username can only be changed once every 14 days.');
      }
      const u = (patch.username ?? '').toLowerCase().trim();
      if (u.length > 0) {
        if (!/^[a-z0-9_.]{3,24}$/.test(u)) {
          throw new ApiError(400, ErrorCodes.VALIDATION_ERROR, 'Invalid username format.');
        }
        const taken = await userRepository.findByUsername(u);
        if (taken && taken._id.toString() !== userId.toString()) {
          throw new ApiError(409, ErrorCodes.USERNAME_TAKEN, 'That username is already taken.');
        }
      }
      update.username = u.length > 0 ? u : null;
      update.lastUsernameChangeAt = now;
    }

    await userRepository.updateProfile(userId.toString(), update as any);
    if (patch.preferences !== undefined) {
      const fields = preferencePatchToSetFields(patch.preferences);
      if (Object.keys(fields).length > 0) {
        await userRepository.setPreferenceFields(userId.toString(), fields);
      }
    }
    const updated = await userRepository.findById(userId.toString());
    if (!updated) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');
    return toProfile(updated);
  },

  /**
   * Permanently deletes a user account and everything it owns.
   *
   * What goes: boards the account owns with all of their lists, cards,
   * collaborator rows, presence, activity, mentions, notifications and media;
   * the account's media library items that are not attached to any board; its
   * avatar; its collaborator rows, presence, mentions and notifications on
   * other people's boards; its card assignments; and its workspace
   * memberships.
   *
   * What stays: content the account contributed to boards it does not own
   * (comments, attachments, activity entries) -- that belongs to the board.
   *
   * Workspaces it owns are deleted when it is the only member. A workspace
   * with other members is handed to its longest-standing remaining member
   * instead, so nobody else loses the workspace or its board visibility.
   *
   * Database writes run in one transaction where the deployment supports it.
   * Without one, access grants are revoked first and the account row last, so
   * a failure part-way leaves no one with stray access and the account still
   * able to retry. Cloudinary assets are destroyed only after the database
   * commits (best effort): a stray file is recoverable, a record pointing at a
   * destroyed file is not.
   */
  async deleteAccount(userId: Types.ObjectId, password: string) {
    const account = await userRepository.findById(userId.toString());
    if (!account) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Account not found');

    const matches = await bcrypt.compare(password, account.passwordHash);
    if (!matches) {
      // 400 rather than 401: the session is fine, the confirmation is wrong,
      // and a 401 would trigger the client's refresh-and-retry interceptor.
      throw new ApiError(400, ErrorCodes.INVALID_CREDENTIALS, 'Password is incorrect');
    }

    const ownedBoardIds = await boardRepository.listIdsOwnedBy(userId);
    const [boardMedia, libraryMedia] = await Promise.all([
      ownedBoardIds.length > 0 ? mediaRepository.listForBoards(ownedBoardIds) : Promise.resolve([]),
      mediaRepository.listUnattachedForOwner(userId)
    ]);
    const mediaById = new Map(
      [...boardMedia, ...libraryMedia].map(row => [row._id.toString(), row])
    );
    const media = [...mediaById.values()];
    const assets: {publicId: string; resourceType: CloudinaryResourceType}[] = media
      .filter(row => Boolean(row.publicId))
      .map(row => ({publicId: row.publicId, resourceType: row.resourceType ?? 'image'}));
    if (account.avatarPublicId) {
      assets.push({publicId: account.avatarPublicId, resourceType: 'image'});
    }

    const transferredWorkspaces = await withProductTransaction(async session => {
      // 1. Revoke access first: nobody keeps a seat on the doomed boards, and
      //    the account loses its seats everywhere else.
      await boardCollaboratorRepository.deleteForBoards(ownedBoardIds, session);
      await boardCollaboratorRepository.deleteForUser(userId, session);

      // 2. Workspaces: delete solo ones, hand shared ones to another member.
      const ownedWorkspaces = await workspaceRepository.listOwnedBy(userId, session);
      const soloWorkspaceIds: Types.ObjectId[] = [];
      const transferred: string[] = [];
      for (const workspace of ownedWorkspaces) {
        const others = await workspaceRepository.listOtherMembers(workspace._id, userId, session);
        const heir = others[0];
        if (heir) {
          await workspaceRepository.transferOwnership(workspace._id, heir.userId, session);
          transferred.push(workspace._id.toString());
        } else {
          soloWorkspaceIds.push(workspace._id);
        }
      }
      await workspaceRepository.deleteMembershipsForUser(userId, session);
      if (soloWorkspaceIds.length > 0) {
        await workspaceRepository.deleteByIds(soloWorkspaceIds, session);
      }

      // 3. Everything hanging off the owned boards, and the account's traces.
      await mentionRepository.deleteForUserOrBoards(userId, ownedBoardIds, session);
      await notificationRepository.deleteForUserOrBoards(userId, ownedBoardIds, session);
      await boardPresenceRepository.deleteForUserOrBoards(userId, ownedBoardIds, session);
      await cardRepository.pullMember(userId, session);
      if (ownedBoardIds.length > 0) {
        await activityLogRepository.deleteForBoards(ownedBoardIds, session);
        await cardRepository.deleteForBoards(ownedBoardIds, session);
        await listRepository.deleteForBoards(ownedBoardIds, session);
      }
      if (media.length > 0) {
        await mediaRepository.deleteByIds(media.map(row => row._id as Types.ObjectId), session);
      }
      if (ownedBoardIds.length > 0) {
        await boardRepository.deleteByIds(ownedBoardIds, session);
      }

      // 4. The account itself, last.
      await userRepository.deleteById(userId, session);
      return transferred;
    });

    const failed: string[] = [];
    await Promise.all(
      assets.map(asset =>
        deleteFromCloudinary(asset.publicId, asset.resourceType).catch(() => {
          failed.push(asset.publicId);
        })
      )
    );
    if (failed.length > 0) {
      logger.warn(
        {userId: userId.toString(), publicIds: failed},
        'Could not destroy some Cloudinary assets of a deleted account'
      );
    }

    logger.info(
      {
        userId: userId.toString(),
        boards: ownedBoardIds.length,
        media: media.length,
        transferredWorkspaces
      },
      'Account deleted'
    );
    return {success: true as const};
  },

  /**
   * Visibility-filtered profile for a collaborator. Returns 404 when the viewer
   * does not share a board with the target (or is not the target).
   */
  async getPublicProfile(viewerId: Types.ObjectId, targetId: Types.ObjectId, boardId?: string) {
    const target = await userRepository.findById(targetId.toString());
    if (!target) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Profile not found');

    const isSelf = viewerId.toString() === targetId.toString();
    if (!isSelf) {
      const shared = await sharesBoard(viewerId, targetId, boardId);
      if (!shared) throw new ApiError(404, ErrorCodes.USER_NOT_FOUND, 'Profile not found');
    }

    // Visibility is enforced by the serializer: fields the viewer is not
    // allowed to see come back as `null` and never reach the client.
    return serializePublicProfile(target, viewerId.toString());
  }
};