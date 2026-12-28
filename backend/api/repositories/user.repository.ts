import {Types} from 'mongoose';
import {UserDocument, UserModel, UserPreferences} from '../models/User.model';
import {ProductSession} from '../utils/transaction';

/**
 * Guesses spent on the current code carry over to a new one while it is still live, so
 * asking for codes again and again does not buy fresh guesses. Once it has expired they
 * start again from zero.
 */
const attemptsAfterReissue = (kind: 'verification' | 'reset') => ({
  $cond: [{$gt: [`$${kind}Expiry`, '$$NOW']}, {$ifNull: [`$${kind}Attempts`, 0]}, 0]
});

export const userRepository = {
  findByEmail: (email: string) =>
    UserModel.findOne({email: email.toLowerCase()}).exec(),

  findById: (id: string) => UserModel.findById(id).exec(),

  findByIds: (ids: Types.ObjectId[]) => UserModel.find({_id: {$in: ids}}).exec(),

  /** Names only, for lists that show many people at once. */
  findNamesByIds: (ids: Types.ObjectId[]) =>
    UserModel.find({_id: {$in: ids}}, {firstName: 1, lastName: 1}).lean().exec(),

  listAll: () => UserModel.find({}).exec(),

  create: (data: Partial<UserDocument>) => UserModel.create(data),

  updateProfile: (
    userId: string,
    data: Partial<
      Pick<
        UserDocument,
        | 'firstName'
        | 'lastName'
        | 'username'
        | 'email'
        | 'displayName'
        | 'jobTitle'
        | 'bio'
        | 'pronouns'
        | 'timezone'
        | 'avatarColor'
        | 'accentColor'
        | 'phone'
        | 'profileVisibility'
        | 'lastUsernameChangeAt'
        | 'lastDisplayNameChangeAt'
      >
    >
  ) => UserModel.updateOne({_id: userId}, data).exec(),

  /** Also ends every existing session (see `tokenVersion`). */
  updatePassword: (userId: string, passwordHash: string) =>
    UserModel.updateOne({_id: userId}, {$set: {passwordHash}, $inc: {tokenVersion: 1}}).exec(),

  setPrimaryWorkspace: (userId: string, workspaceId: Types.ObjectId | null) =>
    UserModel.updateOne({_id: userId}, {workspaceId}).exec(),

  setAvatar: (userId: string, avatarUrl: string, avatarPublicId: string) =>
    UserModel.updateOne({_id: userId}, {avatarUrl, avatarPublicId}).exec(),

  clearAvatar: (userId: string) =>
    UserModel.updateOne(
      {_id: userId},
      {avatarUrl: null, avatarPublicId: null}
    ).exec(),

  findByUsername: (username: string) =>
    UserModel.findOne({username}).exec(),

  setVerificationCode: (email: string, code: string, expiry: Date) =>
    UserModel.updateOne({email: email.toLowerCase()}, [
      {
        $set: {
          verificationAttempts: attemptsAfterReissue('verification'),
          verificationCode: code,
          verificationExpiry: expiry
        }
      }
    ]).exec(),

  /**
   * Spends one guess at the current code, atomically, so parallel guesses
   * cannot exceed the limit. Null when there is no code or no guesses left.
   */
  useCodeAttempt: (email: string, kind: 'verification' | 'reset', max: number) =>
    UserModel.findOneAndUpdate(
      {
        email: email.toLowerCase(),
        [`${kind}Code`]: {$ne: null},
        // `$not` also matches accounts created before the counter existed.
        [`${kind}Attempts`]: {$not: {$gte: max}}
      },
      {$inc: {[`${kind}Attempts`]: 1}},
      {new: true}
    ).exec(),

  /** Gives back the guess a correct code spent, so the next step can check it again. */
  refundCodeAttempt: (email: string, kind: 'verification' | 'reset') =>
    UserModel.updateOne({email: email.toLowerCase()}, {$inc: {[`${kind}Attempts`]: -1}}).exec(),

  clearVerificationCode: (email: string) =>
    UserModel.updateOne(
      {email: email.toLowerCase()},
      {verificationCode: null, verificationExpiry: null}
    ).exec(),

  setResetCode: (email: string, code: string, expiry: Date) =>
    UserModel.updateOne({email: email.toLowerCase()}, [
      {$set: {resetAttempts: attemptsAfterReissue('reset'), resetCode: code, resetExpiry: expiry}}
    ]).exec(),

  /** Swaps an unverified account's details for a new sign-up's (see `authService.register`). */
  replaceUnverified: (id: Types.ObjectId, fields: Record<string, unknown>) =>
    UserModel.findOneAndUpdate(
      {_id: id, isVerified: false},
      {$set: {...fields, verificationAttempts: 0}, $inc: {tokenVersion: 1}},
      {new: true}
    ).exec(),

  clearResetCode: (email: string) =>
    UserModel.updateOne(
      {email: email.toLowerCase()},
      {resetCode: null, resetExpiry: null}
    ).exec(),

  markVerified: (email: string) =>
    UserModel.updateOne(
      {email: email.toLowerCase()},
      {isVerified: true, verificationCode: null, verificationExpiry: null}
    ).exec(),

  /**
   * Sets individual preference leaves by dotted path (e.g.
   * `preferences.notifications.email.mentions`), so a partial patch merges into
   * what is stored atomically instead of a read-modify-write.
   */
  setPreferenceFields: (
    userId: string,
    fields: Record<string, boolean | string>
  ) => UserModel.updateOne({_id: userId}, {$set: fields}).exec(),

  deleteById: (userId: Types.ObjectId, session?: ProductSession) =>
    UserModel.deleteOne({_id: userId}, {session}).exec()
};