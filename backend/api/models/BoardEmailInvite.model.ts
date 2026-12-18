import mongoose, {Schema, Types} from 'mongoose';
import {CollaboratorRole, CollaboratorRoles} from '../constants/product';

/**
 * A board invitation sent to an email address that has no account yet. When
 * someone verifies that address it becomes a normal pending collaborator row
 * with the same token (`boardCollaboratorService.claimEmailInvites`), so the
 * emailed link works once they have signed up.
 */
export interface BoardEmailInviteDocument extends mongoose.Document {
  boardId: Types.ObjectId;
  email: string;
  role: CollaboratorRole;
  invitedBy: Types.ObjectId;
  invitedAt: Date;
  inviteTokenHash: string;
  expiresAt: Date;
}

const BoardEmailInviteSchema = new Schema<BoardEmailInviteDocument>({
  boardId: {type: Schema.Types.ObjectId, ref: 'Board', required: true},
  email: {type: String, required: true, lowercase: true, trim: true},
  role: {type: String, enum: CollaboratorRoles, required: true},
  invitedBy: {type: Schema.Types.ObjectId, ref: 'User', required: true},
  invitedAt: {type: Date, required: true, default: Date.now},
  inviteTokenHash: {type: String, required: true, select: false},
  expiresAt: {type: Date, required: true}
});

// One invite per board and address; a re-invite replaces it.
BoardEmailInviteSchema.index({boardId: 1, email: 1}, {unique: true});
BoardEmailInviteSchema.index({email: 1});
// Mongo removes an invite once it expires.
BoardEmailInviteSchema.index({expiresAt: 1}, {expireAfterSeconds: 0});

export const BoardEmailInviteModel = mongoose.model<BoardEmailInviteDocument>(
  'BoardEmailInvite',
  BoardEmailInviteSchema,
  'board_email_invites'
);
