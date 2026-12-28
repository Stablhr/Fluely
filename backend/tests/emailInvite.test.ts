import jwt from 'jsonwebtoken';
import mongoose, {Types} from 'mongoose';
import request from 'supertest';
import {MongoMemoryReplSet} from 'mongodb-memory-server-core';

jest.mock('../api/services/email.service', () => ({
  emailService: {sendEmail: jest.fn(async () => undefined)}
}));

import app from '../app';
import {env} from '../api/config/env';
import {ACCESS_TOKEN_COOKIE, CSRF_COOKIE, REFRESH_TOKEN_COOKIE} from '../api/constants/cookies';
import {hashToken} from '../api/utils/crypto';
import {UserModel} from '../api/models/User.model';
import {BoardModel} from '../api/models/Board.model';
import {BoardCollaboratorModel} from '../api/models/BoardCollaborator.model';
import {WORKSPACE_PEOPLE_LIMIT} from '../api/constants/product';
import {BoardEmailInviteModel} from '../api/models/BoardEmailInvite.model';
import {emailService} from '../api/services/email.service';
import {authService} from '../api/services/auth.service';
import {EMAIL_INVITES_PER_DAY} from '../api/services/boardCollaborator.service';

/*
 * Inviting an address that has no account (#25): it gets an email with a
 * sign-up link, and once that address is verified the same link opens a
 * normal invitation the new person can accept.
 */

let mongo: MongoMemoryReplSet;

beforeAll(async () => {
  mongo = await MongoMemoryReplSet.create({replSet: {count: 1}});
  await mongoose.connect(mongo.getUri(), {autoIndex: false});
}, 120_000);

afterEach(async () => {
  (emailService.sendEmail as jest.Mock).mockClear();
  await Promise.all(Object.values(mongoose.connection.collections).map(c => c.deleteMany({})));
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

function as(userId: Types.ObjectId) {
  const access = jwt.sign({userId: userId.toString(), type: 'user'}, env.JWT_SECRET, {expiresIn: 900});
  const refresh = jwt.sign({userId: userId.toString(), type: 'user'}, env.JWT_REFRESH_SECRET, {
    expiresIn: 3600,
    jwtid: hashToken(String(Math.random()))
  });
  const cookie = `${ACCESS_TOKEN_COOKIE}=${access}; ${REFRESH_TOKEN_COOKIE}=${refresh}; ${CSRF_COOKIE}=csrf`;
  return {
    get: (path: string) => request(app).get(path).set('Cookie', cookie),
    post: (path: string, body: object) =>
      request(app).post(path).set('Cookie', cookie).set('X-CSRF-Token', 'csrf').send(body),
    del: (path: string) => request(app).delete(path).set('Cookie', cookie).set('X-CSRF-Token', 'csrf')
  };
}

const NEW_EMAIL = 'newcomer@example.test';

async function ownerWithBoard() {
  const owner = await UserModel.create({
    firstName: 'Lead',
    lastName: 'Person',
    email: 'lead@example.test',
    passwordHash: 'x',
    isVerified: true
  });
  const board = await BoardModel.create({name: 'Launch', ownerId: owner._id});
  return {owner, board};
}

/** The invite token, read from the sign-up link in the email. */
function tokenFromEmail(): string {
  const calls = (emailService.sendEmail as jest.Mock).mock.calls;
  const [{to, text}] = calls[calls.length - 1];
  expect(to).toBe(NEW_EMAIL);
  const link = new URL((text as string).match(/https?:\/\/\S+\/sign-up\?\S+/)![0]);
  expect(link.searchParams.get('email')).toBe(NEW_EMAIL);
  const redirect = new URL(link.searchParams.get('redirect')!, 'http://x');
  expect(redirect.pathname).toBe('/invite');
  return redirect.searchParams.get('token')!;
}

describe('inviting an email with no account', () => {
  it('emails a sign-up link that opens the invitation once the account is verified', async () => {
    const {owner, board} = await ownerWithBoard();

    const invited = await as(owner._id).post(`/api/boards/${board._id}/collaborators`, {email: NEW_EMAIL, role: 'editor'});
    expect(invited.status).toBeLessThan(300);
    expect(invited.body.collaborator).toMatchObject({email: NEW_EMAIL, status: 'pending', role: 'editor'});
    const token = tokenFromEmail();

    const list = await as(owner._id).get(`/api/boards/${board._id}/collaborators`);
    expect(list.body.collaborators.map((c: {email: string}) => c.email)).toContain(NEW_EMAIL);

    await authService.register({firstName: 'New', lastName: 'Comer', username: 'newcomer', email: NEW_EMAIL, password: 'Long-pass-1!'});
    const code = (await UserModel.findOne({email: NEW_EMAIL}))!.verificationCode!;
    await authService.verify(NEW_EMAIL, code);
    const newcomer = (await UserModel.findOne({email: NEW_EMAIL}))!;
    expect(await BoardEmailInviteModel.countDocuments()).toBe(0);

    const details = await as(newcomer._id).get(`/api/invitations/${token}`);
    expect(details.status).toBe(200);
    expect(details.body).toMatchObject({boardId: board._id.toString(), boardName: 'Launch', role: 'editor'});

    const accepted = await as(newcomer._id).post(`/api/invitations/${token}/respond`, {decision: 'accepted'});
    expect(accepted.status).toBe(200);
    const boards = await as(newcomer._id).get('/api/boards?scope=accessible');
    expect((boards.body.boards as {id: string}[]).map(b => b.id)).toEqual([board._id.toString()]);
  });

  it('caps invites to new addresses per day, since they email strangers', async () => {
    const {owner, board} = await ownerWithBoard();
    for (let i = 0; i < EMAIL_INVITES_PER_DAY; i += 1) {
      const res = await as(owner._id).post(`/api/boards/${board._id}/collaborators`, {email: `p${i}@example.test`, role: 'viewer'});
      expect(res.status).toBeLessThan(300);
    }
    const over = await as(owner._id).post(`/api/boards/${board._id}/collaborators`, {email: 'one-more@example.test', role: 'viewer'});
    expect(over.status).toBe(429);
  });

  it('lets the owner cancel it before anyone signs up', async () => {
    const {owner, board} = await ownerWithBoard();
    const invited = await as(owner._id).post(`/api/boards/${board._id}/collaborators`, {email: NEW_EMAIL, role: 'viewer'});

    const cancelled = await as(owner._id).del(`/api/boards/${board._id}/collaborators/${invited.body.collaborator.id}`);
    expect(cancelled.status).toBe(200);
    expect(await BoardEmailInviteModel.countDocuments()).toBe(0);
  });
});

describe('plan limits on inviting', () => {
  const invite = (owner: Types.ObjectId, board: Types.ObjectId, email: string) =>
    as(owner).post(`/api/boards/${board}/collaborators`, {email, role: 'viewer'});

  it('refuses invites on the Free plan and keeps the people already there', async () => {
    const {owner, board} = await ownerWithBoard();
    const friend = new Types.ObjectId();
    await BoardCollaboratorModel.create({boardId: board._id, userId: friend, role: 'viewer', status: 'accepted', invitedBy: owner._id});
    await UserModel.updateOne({_id: owner._id}, {'preferences.plan': 'personal'});

    const res = await invite(owner._id, board._id, NEW_EMAIL);

    expect(res.status).toBe(403);
    expect(res.body.code).toBe('PLAN_UPGRADE_REQUIRED');
    expect(emailService.sendEmail).not.toHaveBeenCalled();
    expect(await BoardCollaboratorModel.countDocuments({userId: friend, status: 'accepted'})).toBe(1);
  });

  it('counts each person once across boards and stops at the limit', async () => {
    const {owner, board} = await ownerWithBoard();
    const second = await BoardModel.create({name: 'Second', ownerId: owner._id});
    const known = await UserModel.create({
      firstName: 'Known', lastName: 'Person', email: 'known@example.test', passwordHash: 'x', isVerified: true
    });
    const row = (boardId: Types.ObjectId, userId: Types.ObjectId, status = 'accepted') => ({
      boardId, userId, status, role: 'viewer', invitedBy: owner._id
    });
    // Owner + known + the rest = one seat short of the limit.
    const others = Array.from({length: WORKSPACE_PEOPLE_LIMIT - 3}, () => new Types.ObjectId());
    await BoardCollaboratorModel.insertMany([
      row(board._id, known._id),
      ...others.map(id => row(board._id, id)),
      row(second._id, others[0]),
      row(second._id, new Types.ObjectId(), 'declined')
    ]);

    expect((await invite(owner._id, board._id, NEW_EMAIL)).status).toBeLessThan(300);

    const full = await invite(owner._id, board._id, 'one-too-many@example.test');
    expect(full.status).toBe(403);
    expect(full.body.code).toBe('PEOPLE_LIMIT_REACHED');

    // Someone already on the team can still be added to another board.
    expect((await invite(owner._id, second._id, 'known@example.test')).status).toBeLessThan(300);
  });
});
