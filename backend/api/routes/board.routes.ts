import {Router} from 'express';
import {boardController} from '../controllers/board.controller';
import {boardCollaboratorController} from '../controllers/boardCollaborator.controller';
import {listController} from '../controllers/list.controller';
import {cardController} from '../controllers/card.controller';
import {activityController} from '../controllers/activity.controller';
import {pollController} from '../controllers/poll.controller';
import {validateRequest} from '../middleware/validation';
import {requireAuth, requireUser} from '../middleware/auth';
import {requireBoardAccess} from '../middleware/boardAccess';
import {authActionLimiter, authReadLimiter, backgroundReadLimiter, pollLimiter} from '../middleware/rateLimit';
import {
  activityQuerySchema,
  boardCreateSchema,
  boardIdParamsSchema,
  boardListQuerySchema,
  boardPatchSchema,
  boardPublicSlugParamsSchema,
  boardVisibilityPatchSchema,
  cardCreateSchema,
  cardIdParamsSchema,
  cardMemberPatchSchema,
  cardMoveSchema,
  cardPatchSchema,
  cardReorderSchema,
  collaboratorIdParamsSchema,
  collaboratorInviteSchema,
  collaboratorRolePatchSchema,
  commentIdParamsSchema,
  invitationIdParamsSchema,
  invitationRespondSchema,
  listCreateSchema,
  listIdParamsSchema,
  listPatchSchema,
  listReorderSchema,
  pollQuerySchema,
  reactionSchema,
  reactionClaimSchema
} from '../dtos/product.dto';

const router = Router();

router.use(requireAuth, requireUser);

// ── Public by slug ────────────────────────────────────────────────
// Declared before `/:boardId` so "public" is never read as an id.
// Still requires a signed-in user account, per the product default.
router.get(
  '/public/:boardPublicSlug',
  authReadLimiter,
  validateRequest({params: boardPublicSlugParamsSchema}),
  boardController.getPublic
);

// ── Collection ────────────────────────────────────────────────────
router.get(
  '/',
  authReadLimiter,
  validateRequest({query: boardListQuerySchema}),
  boardController.list
);

router.post(
  '/',
  authActionLimiter,
  validateRequest({body: boardCreateSchema}),
  boardController.create
);

// ── Invitations for the signed-in person ──────────────────────────
// Refreshed alongside the notification bell, so it shares the background
// polling budget instead of the interactive read one.
router.get(
  '/invitations',
  backgroundReadLimiter,
  boardCollaboratorController.listPending
);

router.post(
  '/invitations/:invitationId',
  authActionLimiter,
  validateRequest({params: invitationIdParamsSchema, body: invitationRespondSchema}),
  boardCollaboratorController.respond
);

// ── Single board ──────────────────────────────────────────────────
router.get(
  '/:boardId',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  boardController.get
);

router.patch(
  '/:boardId',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: boardPatchSchema}),
  requireBoardAccess('write'),
  boardController.update
);

router.delete(
  '/:boardId',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('owner'),
  boardController.remove
);

/**
 * Visibility is owner-only, and deliberately not folded into the general board
 * PATCH: a separate route keeps the narrower permission check unambiguous.
 */
router.patch(
  '/:boardId/visibility',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: boardVisibilityPatchSchema}),
  requireBoardAccess('owner'),
  boardController.setVisibility
);

// ── Structure (lists and cards in one read) ───────────────────────
router.get(
  '/:boardId/structure',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  boardController.structure
);

// ── Audit trail ───────────────────────────────────────────────────
router.get(
  '/:boardId/activity',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema, query: activityQuerySchema}),
  requireBoardAccess('read'),
  activityController.list
);

// ── Poll (board sync + presence) ──────────────────────────────────
router.get(
  '/:boardId/poll',
  pollLimiter,
  validateRequest({params: boardIdParamsSchema, query: pollQuerySchema}),
  requireBoardAccess('read'),
  pollController.poll
);

// ── Lists ─────────────────────────────────────────────────────────
router.get(
  '/:boardId/lists',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  listController.list
);

router.post(
  '/:boardId/lists',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: listCreateSchema}),
  requireBoardAccess('write'),
  listController.create
);

router.patch(
  '/:boardId/list-order',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: listReorderSchema}),
  requireBoardAccess('write'),
  listController.reorder
);

router.patch(
  '/:boardId/lists/:listId',
  authActionLimiter,
  validateRequest({params: listIdParamsSchema, body: listPatchSchema}),
  requireBoardAccess('write'),
  listController.update
);

router.delete(
  '/:boardId/lists/:listId',
  authActionLimiter,
  validateRequest({params: listIdParamsSchema}),
  requireBoardAccess('write'),
  listController.remove
);

// ── Cards ─────────────────────────────────────────────────────────
router.get(
  '/:boardId/cards',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  cardController.list
);

router.post(
  '/:boardId/cards',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: cardCreateSchema}),
  requireBoardAccess('write'),
  cardController.create
);

router.patch(
  '/:boardId/lists/:listId/card-order',
  authActionLimiter,
  validateRequest({params: listIdParamsSchema, body: cardReorderSchema}),
  requireBoardAccess('write'),
  cardController.reorder
);

router.patch(
  '/:boardId/cards/:cardId',
  authActionLimiter,
  validateRequest({params: cardIdParamsSchema, body: cardPatchSchema}),
  requireBoardAccess('write'),
  cardController.update
);

/**
 * Assignments are owner-only even though editing a card is not. A separate
 * route keeps that narrower rule explicit and gives the UI a single endpoint
 * that cannot be bypassed through the general card PATCH.
 */
router.patch(
  '/:boardId/cards/:cardId/members',
  authActionLimiter,
  validateRequest({params: cardIdParamsSchema, body: cardMemberPatchSchema}),
  requireBoardAccess('owner'),
  cardController.setMember
);

/** Declared after the PATCH so "move" is never read as a card id. */
router.post(
  '/:boardId/cards/:cardId/move',
  authActionLimiter,
  validateRequest({params: cardIdParamsSchema, body: cardMoveSchema}),
  requireBoardAccess('write'),
  cardController.move
);

/**
 * Toggles the caller's reaction on a comment. Only read access is required
 * here: the board's `settings.commentPermission` decides who may react, and
 * the service applies it.
 */
router.post(
  '/:boardId/cards/:cardId/comments/:commentId/reactions',
  authActionLimiter,
  validateRequest({params: commentIdParamsSchema, body: reactionSchema}),
  requireBoardAccess('read'),
  cardController.toggleCommentReaction
);

// Attributes old anonymous reactions to the person whose browser remembers
// making them (see cardService.claimLegacyReactions).
router.post(
  '/:boardId/reactions/claim',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: reactionClaimSchema}),
  requireBoardAccess('read'),
  cardController.claimLegacyReactions
);

router.delete(
  '/:boardId/cards/:cardId',
  authActionLimiter,
  validateRequest({params: cardIdParamsSchema}),
  requireBoardAccess('write'),
  cardController.remove
);

// ── Collaborators ─────────────────────────────────────────────────
router.get(
  '/:boardId/members',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  boardCollaboratorController.listMembers
);

router.get(
  '/:boardId/collaborators',
  authReadLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  boardCollaboratorController.list
);

router.post(
  '/:boardId/collaborators',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema, body: collaboratorInviteSchema}),
  requireBoardAccess('owner'),
  boardCollaboratorController.invite
);

router.post(
  '/:boardId/collaborators/:collaboratorId/resend',
  authActionLimiter,
  validateRequest({params: collaboratorIdParamsSchema}),
  requireBoardAccess('owner'),
  boardCollaboratorController.resend
);

router.patch(
  '/:boardId/collaborators/:collaboratorId',
  authActionLimiter,
  validateRequest({
    params: collaboratorIdParamsSchema,
    body: collaboratorRolePatchSchema
  }),
  requireBoardAccess('owner'),
  boardCollaboratorController.setRole
);

// The caller leaves a board they were invited to.
router.delete(
  '/:boardId/membership',
  authActionLimiter,
  validateRequest({params: boardIdParamsSchema}),
  requireBoardAccess('read'),
  boardCollaboratorController.leave
);

router.delete(
  '/:boardId/collaborators/:collaboratorId',
  authActionLimiter,
  validateRequest({params: collaboratorIdParamsSchema}),
  requireBoardAccess('owner'),
  boardCollaboratorController.remove
);

export default router;
