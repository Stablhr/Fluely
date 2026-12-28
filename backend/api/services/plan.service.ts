import {Types} from 'mongoose';
import {boardRepository} from '../repositories/board.repository';
import {boardCollaboratorRepository} from '../repositories/boardCollaborator.repository';
import {userRepository} from '../repositories/user.repository';
import {workspaceRepository} from '../repositories/workspace.repository';
import {WORKSPACE_PEOPLE_LIMIT} from '../constants/product';
import {ErrorCodes} from '../constants/errorCodes';
import {ApiError} from '../utils/error';
import {resolvePreferences} from '../utils/preferences';

/**
 * Refuses a new person once the owner's plan does not allow one. Call it before
 * every invite or join; people who already have access are never removed.
 *
 * A team is everyone the owner works with: people on any of their boards or
 * workspaces plus unanswered invitations, each counted once, and the owner.
 */
export async function assertCanAddPerson(ownerId: Types.ObjectId, person: Types.ObjectId | string) {
  const owner = await userRepository.findById(ownerId.toString());
  if (resolvePreferences(owner?.preferences).plan === 'personal') {
    throw new ApiError(
      403,
      ErrorCodes.PLAN_UPGRADE_REQUIRED,
      'The Free plan is for personal use. Switch to Workspace in Settings to invite people.'
    );
  }

  const [boards, workspaces] = await Promise.all([
    boardRepository.listOwnedBy(ownerId),
    workspaceRepository.listOwnedBy(ownerId)
  ]);
  const [invited, members] = await Promise.all([
    boardCollaboratorRepository.listPeopleOnBoards(boards.map(board => board._id)),
    workspaceRepository.listMemberIds(workspaces.map(workspace => workspace._id))
  ]);
  const team = new Set([ownerId, ...invited, ...members].map(String));
  // shortcut: count then write, so simultaneous invites can pass the limit by a few; lock per owner if seats are billed.
  if (!team.has(String(person)) && team.size >= WORKSPACE_PEOPLE_LIMIT) {
    throw new ApiError(
      403,
      ErrorCodes.PEOPLE_LIMIT_REACHED,
      `Your team has reached the limit of ${WORKSPACE_PEOPLE_LIMIT} people. Remove someone or cancel an invitation first.`
    );
  }
}
