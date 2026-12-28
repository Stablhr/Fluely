import {z} from 'zod';
import {MAX_PREVIEW_URL_LENGTH} from '../constants/linkPreview';
import {AccountPlans, BoardVisibilities} from '../constants/product';

const objectId = z.string().regex(/^[a-f\d]{24}$/i, 'Invalid ObjectId');
const text = (max: number) => z.string().trim().max(max);
const requiredText = (max: number) => z.string().trim().min(1).max(max);
const optionalDate = z.string().datetime({offset: true}).optional();
const localDateTime = z.string().trim().min(1).max(80);

export function isIanaTimezone(value: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', {timeZone: value}).format();
    return true;
  } catch {
    return false;
  }
}

const timezone = z.string().trim().refine(isIanaTimezone, 'Invalid IANA timezone');

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20)
});

export const boardIdParamsSchema = z.object({boardId: objectId});
export const listIdParamsSchema = z.object({boardId: objectId, listId: objectId});
export const cardIdParamsSchema = z.object({boardId: objectId, cardId: objectId});
export const labelIdParamsSchema = z.object({boardId: objectId, labelId: requiredText(80)});
export const memberIdParamsSchema = z.object({boardId: objectId, memberId: objectId});
export const invitationIdParamsSchema = z.object({invitationId: objectId});
export const notificationIdParamsSchema = z.object({notificationId: objectId});
export const shareIdParamsSchema = z.object({shareId: objectId});
export const tokenParamsSchema = z.object({token: requiredText(32)});export const mediaIdParamsSchema = z.object({mediaId: objectId});
export const accountIdParamsSchema = z.object({accountId: objectId});
export const postIdParamsSchema = z.object({postId: objectId});
export const jobIdParamsSchema = z.object({jobId: objectId});
export const socialCardParamsSchema = z.object({boardId: objectId, cardId: objectId});

export const preferencesSchema = z.object({
  theme: z.enum(['system', 'light', 'dark']).optional(),
  timezone: timezone.optional()
}).refine(value => value.theme !== undefined || value.timezone !== undefined, 'At least one preference is required');

export const preferencesPatchSchema = preferencesSchema;

/**
 * A board background the client may set directly: the default surface or a hex
 * colour. The frontend renders `background` straight into CSS, so a URL,
 * `url(...)`, gradient or any other free text is refused here -- a photo
 * background is chosen through `backgroundMediaId` instead, and the server fills
 * in the stored media's Cloudinary URL itself.
 */
export const BOARD_BACKGROUND_HEX = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i;
const boardBackground = z
  .string()
  .trim()
  .refine(
    value => value === 'default' || BOARD_BACKGROUND_HEX.test(value),
    'Background must be "default" or a hex colour like #1f2937'
  );

export const boardCreateSchema = z.object({
  name: requiredText(120),
  description: text(5000).default(''),
  visibility: z.enum(['private', 'workspace', 'public']).default('private'),
  // Same rule as PATCH: a photo can only be set afterwards, from media
  // uploaded to the board, so a new board can't point at an outside URL.
  background: boardBackground.default('default'),
  settings: z.object({
    commentPermission: z.enum(['everyone', 'members', 'editors']).default('members'),
    selfJoin: z.boolean().default(false)
  }).default({commentPermission: 'members', selfJoin: false}),
  labels: z.array(z.object({
    id: requiredText(80),
    name: requiredText(60),
    color: requiredText(30)
  })).max(50).default([]),
  template: z.enum(['blank', 'simple', 'social_content']).default('blank')
});


export const boardPatchSchema = z.object({
  name: requiredText(120).optional(),
  description: text(5000).optional(),
  background: boardBackground.optional(),
  backgroundMediaId: objectId.nullable().optional(),
  settings: z.object({
    commentPermission: z.enum(['everyone', 'members', 'editors']).optional(),
    selfJoin: z.boolean().optional()
  }).optional(),
  labels: z.array(z.object({
    id: requiredText(80),
    name: requiredText(60),
    color: requiredText(30)
  })).max(50).optional(),
  listOrder: z.array(objectId).max(1000).optional(),
  archivedAt: z.string().datetime({offset: true}).nullable().optional(),
  expectedRevision: z.number().int().positive().optional()
})
  .refine(value => Object.keys(value).length > 0, 'At least one field is required')
  .refine(
    value => value.background === undefined || value.backgroundMediaId === undefined,
    'Send either background or backgroundMediaId, not both'
  );

export const boardListQuerySchema = paginationQuerySchema.extend({
  scope: z.enum(['accessible', 'discoverable']).default('accessible'),
  search: text(200).optional(),
  visibility: z.enum(['private', 'workspace', 'public']).optional()
});

/**
 * Deliberately narrower than `boardPatchSchema`. Visibility has its own
 * owner-only route, and reusing the general patch schema here would let a
 * request smuggle name or description changes through the permission check that
 * guards visibility.
 */
export const boardVisibilityPatchSchema = z.object({
  visibility: z.enum(['private', 'workspace', 'public']),
  expectedRevision: z.number().int().positive().optional()
});

export const collaboratorInviteSchema = z.object({
  email: z.string().trim().toLowerCase().email().max(320),
  role: z.enum(['editor', 'viewer']).default('viewer')
});

export const collaboratorRolePatchSchema = z.object({
  role: z.enum(['editor', 'viewer'])
});

export const collaboratorIdParamsSchema = z.object({
  boardId: objectId,
  collaboratorId: objectId
});

export const invitationRespondSchema = z.object({
  decision: z.enum(['accepted', 'declined'])
});

export const boardPublicSlugParamsSchema = z.object({
  boardPublicSlug: z.string().trim().min(6).max(64)
});

export const listCreateSchema = z.object({
  name: requiredText(120),
  assignee: objectId.nullable().optional(),
  backgroundColor: text(30).optional(),
  position: z.number().finite().optional(),
  expectedRevision: z.number().int().positive().optional()
});

export const listPatchSchema = z.object({
  name: requiredText(120).optional(),
  assignee: objectId.nullable().optional(),
  collapsed: z.boolean().optional(),
  cardOrder: z.array(objectId).max(10000).optional(),
  backgroundColor: text(30).nullable().optional(),
  position: z.number().finite().optional(),
  archivedAt: z.string().datetime({offset: true}).nullable().optional(),
  expectedRevision: z.number().int().positive().optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

export const listReorderSchema = z.object({
  listOrder: z.array(objectId).min(1).max(1000),
  expectedRevision: z.number().int().positive()
});

export const cardCreateSchema = z.object({
  listId: objectId,
  title: requiredText(300),
  desc: text(20000).default(''),
  coverMediaId: objectId.nullable().optional(),
  coverSize: z.enum(['small', 'medium', 'large', 'full']).default('medium'),
  labelIds: z.array(requiredText(80)).max(50).default([]),
  memberIds: z.array(objectId).max(100).default([]),
  dueDate: optionalDate,
  startDate: optionalDate,
  location: text(500).nullable().optional(),
  watching: z.boolean().default(false),
  mediaIds: z.array(objectId).max(100).default([]),
  expectedRevision: z.number().int().positive().optional()
});

export const cardPatchSchema = z.object({
  title: requiredText(300).optional(),
  desc: text(20000).optional(),
  coverMediaId: objectId.nullable().optional(),
  coverSize: z.enum(['small', 'medium', 'large', 'full']).optional(),
  labelIds: z.array(requiredText(80)).max(50).optional(),
  memberIds: z.array(objectId).max(100).optional(),
  dueDate: z.string().datetime({offset: true}).nullable().optional(),
  startDate: z.string().datetime({offset: true}).nullable().optional(),
  location: text(500).nullable().optional(),
  watching: z.boolean().optional(),
  archived: z.boolean().optional(),
  done: z.boolean().optional(),
  mediaIds: z.array(objectId).max(100).optional(),
  comments: z.array(z.object({
    id: requiredText(80),
    authorId: objectId.nullable().optional(),
    parentId: requiredText(80).nullable().optional(),
    text: text(10000),
    // Reactions are written only through the reactions endpoint. Still accepted
    // so older clients that echo them back do not get a 400, but ignored.
    reactions: z.unknown().optional(),
    createdAt: z.string().datetime({offset: true}).optional()
  })).optional(),
  expectedRevision: z.number().int().positive().optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

export const cardMemberPatchSchema = z.object({
  userId: objectId,
  action: z.enum(['add', 'remove']),
  expectedRevision: z.number().int().positive().optional()
});

export const cardMoveSchema = z.object({
  listId: objectId,
  // Fractional-indexing anchors: the cards the moved card is being dropped
  // between. The server computes its new position from their current positions,
  // which is what makes a move survive concurrent moves of other cards -- the
  // anchors are stable ids, not a stale array index.
  beforeId: objectId.optional(),
  afterId: objectId.optional(),
  // Place the card at the end of the target list. The server derives the
  // position from the list's current last card, so the card always lands after
  // everything else even if the client had a stale view of the list.
  appendToEnd: z.boolean().optional(),
  // Destination index within the target list, used only as a fallback when the
  // anchors are unavailable (legacy clients, deleted neighbours).
  index: z.number().int().min(0).max(100000).optional(),
  cardOrder: z.array(objectId).max(10000).optional(),
  expectedRevision: z.number().int().positive()
});

export const cardReorderSchema = z.object({
  cardOrder: z.array(objectId).min(1).max(10000),
  expectedRevision: z.number().int().positive()
});

export const labelCreateSchema = z.object({
  name: requiredText(60),
  color: requiredText(30)
});

export const labelPatchSchema = z.object({
  name: requiredText(60).optional(),
  color: requiredText(30).optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

export const commentCreateSchema = z.object({
  body: requiredText(5000)
});

export const commentPatchSchema = z.object({
  body: requiredText(5000)
});

/**
 * An emoji key. It doubles as a MongoDB field name, so beyond looking like an
 * emoji it must never contain `.` or `$`: rejecting every ASCII character
 * (letters, digits, punctuation, whitespace, control characters) and any
 * Unicode whitespace covers that.
 */
export const reactionEmoji = z
  .string()
  .trim()
  .min(1)
  // UTF-16 code units, not characters (zod 4's .max counts characters): 👍 is 2.
  .refine(value => value.length <= 16, 'Too long')
  .refine(value => !/[\u0000-\u007f]|\s/.test(value), 'Must be an emoji');

export const commentIdParamsSchema = z.object({
  boardId: objectId,
  cardId: objectId,
  commentId: requiredText(80)
});

export const reactionClaimSchema = z.object({
  claims: z
    .array(
      z.object({
        cardId: objectId,
        commentId: requiredText(80),
        emoji: reactionEmoji
      })
    )
    .min(1)
    .max(200)
});

export const reactionSchema = z.object({
  emoji: reactionEmoji
});

export const memberCreateSchema = z.object({
  actorType: z.enum(['user', 'admin']),
  actorId: objectId,
  role: z.enum(['editor', 'viewer']).default('viewer'),
  color: text(30).optional()
});

export const memberPatchSchema = z.object({
  role: z.enum(['owner', 'editor', 'viewer']).optional(),
  color: text(30).nullable().optional(),
  starred: z.boolean().optional(),
  lastVisitedAt: z.string().datetime({offset: true}).nullable().optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

export const invitationCreateSchema = z.object({
  email: z.string().trim().email().max(320),
  role: z.enum(['editor', 'viewer']).default('viewer')
});

export const shareCreateSchema = z.object({
  hint: requiredText(120),
  expiresAt: z.string().datetime({offset: true}).optional()
});

export const mediaListQuerySchema = paginationQuerySchema.extend({
  kind: z.enum(['image', 'video', 'audio', 'document']).optional(),
  search: text(200).optional()
});

const notificationChannelPatchSchema = z
  .object({
    mentions: z.boolean().optional(),
    invitationResponses: z.boolean().optional()
  })
  .strict();

/**
 * Partial preferences: any subset of the nested keys, deep-merged by the
 * service. Strict at every level so a typo is a 400 rather than a silent no-op.
 */
export const accountPreferencesPatchSchema = z
  .object({
    notifications: z
      .object({
        inApp: notificationChannelPatchSchema.optional(),
        email: notificationChannelPatchSchema.optional()
      })
      .strict()
      .optional(),
    defaultBoardVisibility: z.enum(BoardVisibilities).optional(),
    plan: z.enum(AccountPlans).optional()
  })
  .strict();

export const profilePatchSchema = z.object({
  displayName: z.string().trim().min(2).max(50).optional().nullable(),
  username: z.string().trim().toLowerCase().regex(/^[a-z0-9_.]{3,24}$/).optional().nullable(),
  jobTitle: z.string().trim().max(60).optional().nullable(),
  bio: z.string().trim().max(160).optional().nullable(),
  pronouns: z.string().trim().max(30).optional().nullable(),
  timezone: z.string().trim().max(60).optional().nullable(),
  accentColor: z.string().trim().max(30).optional().nullable(),
  avatarColor: z.string().trim().max(30).optional().nullable(),
  phone: z.string().trim().max(40).optional().nullable(),
  profileVisibility: z.record(z.string(), z.enum(['me', 'boards'])).optional().nullable(),
  preferences: accountPreferencesPatchSchema.optional()
});

/**
 * Deleting an account is irreversible, so the caller re-proves who they are
 * with the current password and types the literal word `DELETE`.
 */
export const accountDeleteSchema = z
  .object({
    password: z.string().min(1, 'Password is required').max(200),
    confirmation: z.literal('DELETE', {error: 'Type DELETE to confirm'})
  })
  .strict();

/** Scope for a direct-to-Cloudinary upload (video / large files). */
export const mediaSignatureSchema = z.object({
  boardId: objectId.optional(),
  cardId: objectId.optional()
});

/** Registers an asset the browser uploaded straight to Cloudinary. */
export const mediaRegisterSchema = z.object({
  boardId: objectId.optional(),
  cardId: objectId.optional(),
  name: requiredText(200),
  url: requiredText(2000),
  publicId: requiredText(500),
  mimeType: requiredText(120),
  sizeBytes: z.coerce.number().int().min(0).max(1024 * 1024 * 1024),
  resourceType: z.enum(['image', 'video', 'raw', 'auto']).default('auto')
});

export const socialAccountCreateSchema = z.object({
  platform: z.enum(['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube']),
  handle: requiredText(100),
  displayName: requiredText(120).optional()
});

export const socialAccountPatchSchema = z.object({
  handle: requiredText(100).optional(),
  displayName: requiredText(120).optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

const repeatSchema = z.object({
  frequency: z.enum(['daily', 'weekly', 'monthly']),
  interval: z.number().int().min(1).max(12).default(1),
  count: z.number().int().min(1).max(52).default(1)
});

const socialPostFields = {
  title: requiredText(300),
  caption: text(2200).default(''),
  mediaIds: z.array(objectId).max(20).default([]),
  cardId: objectId.nullable().optional(),
  platforms: z.array(z.enum(['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube'])).min(1).max(6),
  tags: z.array(requiredText(50)).max(30).default([]),
  aiGeneration: z.boolean().default(false),
  schedule: z.object({
    localDateTime: localDateTime,
    timezone,
    repeat: repeatSchema.default({frequency: 'daily', interval: 1, count: 1})
  }).optional()
};

export const socialPostCreateSchema = z.object(socialPostFields);

export const socialPostPatchSchema = z.object({
  title: requiredText(300).optional(),
  caption: text(2200).optional(),
  mediaIds: z.array(objectId).max(20).optional(),
  cardId: objectId.nullable().optional(),
  platforms: z.array(z.enum(['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube'])).min(1).max(6).optional(),
  tags: z.array(requiredText(50)).max(30).optional(),
  aiGeneration: z.boolean().optional(),
  schedule: z.object({
    localDateTime: localDateTime,
    timezone,
    repeat: repeatSchema.default({frequency: 'daily', interval: 1, count: 1})
  }).nullable().optional()
}).refine(value => Object.keys(value).length > 0, 'At least one field is required');

export const socialPostListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(['draft', 'scheduled', 'queued', 'published', 'failed', 'cancelled']).optional(),
  cardId: objectId.optional(),
  search: text(200).optional()
});

export const runDueSchema = z.object({
  failNextJobId: objectId.optional(),
  forceFailure: z.boolean().default(false)
});

export const retryJobSchema = z.object({
  forceFailure: z.boolean().default(false)
});

export const captionSchema = z.object({
  title: requiredText(300),
  tone: z.enum(['neutral', 'friendly', 'professional', 'playful']).default('friendly'),
  keywords: z.array(requiredText(50)).max(20).default([]),
  platform: z.enum(['instagram', 'facebook', 'x', 'linkedin', 'tiktok', 'youtube']).optional()
});

export const activityQuerySchema = paginationQuerySchema.extend({
  type: text(80).optional(),
  targetId: text(40).optional()
});

export const pollQuerySchema = z.object({
  // Zero is a valid cursor: a board's first revision is 1, and the client seeds
  // its cursor with `board.revision ?? 0`, so rejecting 0 would 400 the very
  // first poll of a board it has not synced yet.
  since: z.coerce.number().int().nonnegative().optional()
});

export const exportQuerySchema = z.object({
  includeArchived: z.coerce.boolean().default(true)
});

export const linkPreviewQuerySchema = z.object({
  url: z.string().trim().min(1).max(MAX_PREVIEW_URL_LENGTH)
});

export type LinkPreviewQuery = z.infer<typeof linkPreviewQuerySchema>;

export type BoardCreateInput = z.infer<typeof boardCreateSchema>;
export type BoardPatchInput = z.infer<typeof boardPatchSchema>;
export type ListCreateInput = z.infer<typeof listCreateSchema>;
export type ListPatchInput = z.infer<typeof listPatchSchema>;
export type CardCreateInput = z.infer<typeof cardCreateSchema>;
export type CardPatchInput = z.infer<typeof cardPatchSchema>;
export type CardMoveInput = z.infer<typeof cardMoveSchema>;
export type MemberCreateInput = z.infer<typeof memberCreateSchema>;
export type MemberPatchInput = z.infer<typeof memberPatchSchema>;
export type InvitationCreateInput = z.infer<typeof invitationCreateSchema>;
export type ShareCreateInput = z.infer<typeof shareCreateSchema>;
export type PreferencesInput = z.infer<typeof preferencesSchema>;
export type SocialPostCreateInput = z.infer<typeof socialPostCreateSchema>;
export type SocialPostPatchInput = z.infer<typeof socialPostPatchSchema>;
export type SocialAccountCreateInput = z.infer<typeof socialAccountCreateSchema>;
export type SocialAccountPatchInput = z.infer<typeof socialAccountPatchSchema>;
export type RunDueInput = z.infer<typeof runDueSchema>;
export type CaptionInput = z.infer<typeof captionSchema>;

export type AccountPreferencesPatchInput = z.infer<typeof accountPreferencesPatchSchema>;
export type AccountDeleteInput = z.infer<typeof accountDeleteSchema>;
