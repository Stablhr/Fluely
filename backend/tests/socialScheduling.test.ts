import {createHash} from 'crypto';
import bcrypt from 'bcrypt';
import jwt from 'jsonwebtoken';
import mongoose, {Types} from 'mongoose';
import request from 'supertest';
import {MongoMemoryServer} from 'mongodb-memory-server-core';

jest.mock('../api/services/email.service', () => ({
  emailService: {sendEmail: jest.fn(async () => undefined)}
}));

import app from '../app';
import {env} from '../api/config/env';
import {ACCESS_TOKEN_COOKIE, CSRF_COOKIE, REFRESH_TOKEN_COOKIE} from '../api/constants/cookies';
import {UserModel} from '../api/models/User.model';
import {WorkspaceModel} from '../api/models/Workspace.model';
import {WorkspaceMemberModel} from '../api/models/WorkspaceMember.model';
import {SocialAccountModel} from '../api/models/SocialAccount.model';
import {PublishingJobModel} from '../api/models/PublishingJob.model';
import {SocialPostModel} from '../api/models/SocialPost.model';
import {publishDueJobs, runPublishingJob} from '../api/services/social/publisher.service';
import {nextOccurrenceDate} from '../api/services/social/posts.service';
import {NotificationModel} from '../api/models/Notification.model';
import * as qstash from '../api/services/social/qstash';
import {downloadMedia, http} from '../api/services/social/providers/http';
import {mediaForPlatform, mediaProblems} from '../api/services/social/media';
import {validateContent} from '../api/services/social/providers/registry';
import {SchedulablePlatform} from '../api/constants/social';
import {PostMedia} from '../api/models/SocialPost.model';
import {composeText} from '../api/services/social/publisher.service';
import {webhookUrl} from '../api/services/social/qstash';
import {zonedToUtc} from '../api/services/social/time';
import {linkedinApiVersion, linkedinProvider, toLittleText} from '../api/services/social/providers/linkedin';
import {accountsFromPages, instagramApiBase, publishToInstagram} from '../api/services/social/providers/meta';
import {explainTikTokError, pickTikTokPrivacy, tiktokProvider} from '../api/services/social/providers/tiktok';
import {ProviderError} from '../api/services/social/providers/types';
import {socialAccountService} from '../api/services/social/accounts.service';
import {encryptToken as encryptForTest} from '../api/utils/tokenCrypto';
import {decryptToken, encryptToken} from '../api/utils/tokenCrypto';
import {hashToken} from '../api/utils/crypto';

jest.setTimeout(30_000);

// These tests describe a fresh setup: no platform app keys, every platform in
// dry-run. A developer's own backend/.env (real keys, LINKEDIN_MODE=live) must
// not leak in -- it changes behaviour and could reach real platform APIs.
const PLATFORM_SETTINGS = [
  'LINKEDIN_CLIENT_ID', 'LINKEDIN_CLIENT_SECRET', 'LINKEDIN_MODE', 'LINKEDIN_ORGANIZATIONS', 'LINKEDIN_API_VERSION',
  'META_APP_ID', 'META_APP_SECRET', 'META_LOGIN_CONFIG_ID', 'META_INSTAGRAM_CONFIG_ID', 'FACEBOOK_MODE', 'INSTAGRAM_MODE',
  'INSTAGRAM_APP_ID', 'INSTAGRAM_APP_SECRET', 'META_FACEBOOK_INCLUDES_INSTAGRAM', 'META_INSTAGRAM_UNIFIED_CONFIG_ID',
  'TIKTOK_CLIENT_KEY', 'TIKTOK_CLIENT_SECRET', 'TIKTOK_MODE', 'TIKTOK_REDIRECT_BASE',
  'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'YOUTUBE_MODE',
  'QSTASH_TOKEN', 'QSTASH_CURRENT_SIGNING_KEY', 'QSTASH_NEXT_SIGNING_KEY'
] as const;
for (const key of PLATFORM_SETTINGS) (env as Record<string, unknown>)[key] = undefined;
(env as Record<string, unknown>).LINKEDIN_ORGANIZATIONS = false;

let mongo: MongoMemoryServer;

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri(), {autoIndex: false});
}, 120_000);

afterEach(async () => {
  await Promise.all(
    Object.values(mongoose.connection.collections).map(collection => collection.deleteMany({}))
  );
});

afterAll(async () => {
  await mongoose.disconnect();
  await mongo?.stop();
});

let counter = 0;
/** A verified user who owns a workspace of their own. */
async function member(workspaceId?: Types.ObjectId) {
  counter += 1;
  const user = await UserModel.create({
    firstName: `Social${counter}`,
    lastName: 'Tester',
    email: `social${counter}@example.test`,
    passwordHash: await bcrypt.hash('Correct-horse-1', 4),
    isVerified: true
  });
  let wsId = workspaceId;
  if (!wsId) {
    const ws = await WorkspaceModel.create({name: `WS ${counter}`, slug: `ws-${counter}`, ownerId: user._id});
    wsId = ws._id as Types.ObjectId;
  }
  await WorkspaceMemberModel.create({workspaceId: wsId, userId: user._id, role: workspaceId ? 'member' : 'owner'});
  await UserModel.updateOne({_id: user._id}, {$set: {workspaceId: wsId}});
  return {userId: user._id as Types.ObjectId, workspaceId: wsId};
}

function session(userId: Types.ObjectId) {
  const access = jwt.sign({userId: userId.toString(), type: 'user'}, env.JWT_SECRET, {expiresIn: 900});
  const refresh = jwt.sign({userId: userId.toString(), type: 'user'}, env.JWT_REFRESH_SECRET, {
    expiresIn: 3600,
    jwtid: hashToken(String(Math.random()))
  });
  const csrf = 'csrf-test-token';
  return {cookie: `${ACCESS_TOKEN_COOKIE}=${access}; ${REFRESH_TOKEN_COOKIE}=${refresh}; ${CSRF_COOKIE}=${csrf}`, csrf};
}

function as(userId: Types.ObjectId) {
  const s = session(userId);
  const wrap = (r: request.Test) => r.set('Cookie', s.cookie).set('X-CSRF-Token', s.csrf);
  return {
    get: (path: string) => wrap(request(app).get(path)),
    post: (path: string, body: object = {}) => wrap(request(app).post(path)).send(body),
    put: (path: string, body: object) => wrap(request(app).put(path)).send(body),
    del: (path: string) => wrap(request(app).delete(path))
  };
}

const image = {
  id: 'm1',
  type: 'image',
  name: 'photo.jpg',
  storageUrl: 'https://res.cloudinary.com/demo/image/upload/photo.jpg',
  dataUrl: 'data:image/jpeg;base64,AAAA',
  size: 1000,
  platformCompat: ['instagram', 'linkedin']
};

/** The address one platform is given for a file. */
function sentUrl(platform: SchedulablePlatform, media: Partial<PostMedia>): string {
  const [sent] = mediaForPlatform(platform, [{id: 'x', type: 'image', name: 'x', size: 1000, platformCompat: [], ...media}]);
  return sent.storageUrl as string;
}

function draft(id: string, platforms: string[], media: object[] = []) {
  return {
    id,
    title: 'Launch',
    caption: 'We launched',
    platforms: platforms.map(platform => ({platform, enabled: true, status: 'pending', caption: '', hashtags: []})),
    media,
    status: 'draft',
    repeat: 'none',
    tags: []
  };
}

describe('social posts', () => {
  it('stores posts per workspace and shares them with workspace members', async () => {
    const owner = await member();
    const teammate = await member(owner.workspaceId);
    const outsider = await member();

    const created = await as(owner.userId).post('/api/social-posts', draft('post-1', ['linkedin'], [image]));
    expect(created.status).toBe(201);
    expect(created.body.post.id).toBe('post-1');
    // The browser-only preview never reaches the server.
    expect(created.body.post.media[0].dataUrl).toBeUndefined();

    const shared = await as(teammate.userId).get('/api/social-posts');
    expect(shared.body.posts.map((p: {id: string}) => p.id)).toEqual(['post-1']);

    const other = await as(outsider.userId).get('/api/social-posts');
    expect(other.body.posts).toEqual([]);
    expect((await as(outsider.userId).get('/api/social-posts/post-1')).status).toBe(404);
  });

  it('imports browser posts once and turns never-queued "scheduled" posts into drafts', async () => {
    const owner = await member();
    const posts = [
      {...draft('local-1', ['instagram']), status: 'scheduled'},
      {...draft('local-2', ['x', 'linkedin']), status: 'idea'}
    ];
    const first = await as(owner.userId).post('/api/social-posts/import', {posts});
    expect(first.body).toEqual({imported: 2, skipped: 0});
    const again = await as(owner.userId).post('/api/social-posts/import', {posts});
    expect(again.body).toEqual({imported: 0, skipped: 2});

    const stored = await SocialPostModel.find({workspaceId: owner.workspaceId}).sort({id: 1});
    expect(stored.map(p => p.status)).toEqual(['draft', 'idea']);
    // X is not schedulable and is dropped rather than failing the import.
    expect(stored[1].platforms.map(t => t.platform)).toEqual(['linkedin']);
  });
});

describe('connecting accounts', () => {
  it('refuses a real connection when the platform has no app keys', async () => {
    const owner = await member();
    const res = await as(owner.userId).post('/api/social-accounts/connect/linkedin');
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('PLATFORM_NOT_CONFIGURED');
    expect(await SocialAccountModel.countDocuments()).toBe(0);
  });

  it('creates a demo account only when asked', async () => {
    const owner = await member();
    const res = await as(owner.userId).post('/api/social-accounts/connect/linkedin', {demo: true});
    expect(res.status).toBe(201);
    expect(res.body.demo).toBe(true);
    expect(res.body.account.platform).toBe('linkedin');
    expect(res.body.account.accessTokenEnc).toBeUndefined();

    const list = await as(owner.userId).get('/api/social-accounts');
    expect(list.body.accounts).toHaveLength(1);
  });

  it('returns a sign-in URL and refuses a callback from another browser', async () => {
    const owner = await member();
    const saved = {id: env.LINKEDIN_CLIENT_ID, secret: env.LINKEDIN_CLIENT_SECRET};
    env.LINKEDIN_CLIENT_ID = 'client-id';
    env.LINKEDIN_CLIENT_SECRET = 'client-secret';
    try {
      const res = await as(owner.userId).post('/api/social-accounts/connect/linkedin');
      expect(res.status).toBe(200);
      const url = new URL(res.body.url);
      expect(url.hostname).toBe('www.linkedin.com');
      expect(url.searchParams.get('scope')).toContain('w_member_social');
      expect(String(res.headers['set-cookie'])).toContain('_social_oauth=');

      // Same state, but without the nonce cookie the browser was given.
      const callback = await request(app).get(
        `/api/social-accounts/oauth/linkedin/callback?code=abc&state=${encodeURIComponent(url.searchParams.get('state')!)}`
      );
      expect(callback.status).toBe(302);
      expect(callback.headers.location).toContain('social=error');
      expect(await SocialAccountModel.countDocuments()).toBe(0);
    } finally {
      env.LINKEDIN_CLIENT_ID = saved.id;
      env.LINKEDIN_CLIENT_SECRET = saved.secret;
    }
  });

  it('returns to the allowed app address the sign-in started from', async () => {
    const owner = await member();
    const saved = {id: env.LINKEDIN_CLIENT_ID, secret: env.LINKEDIN_CLIENT_SECRET, cors: env.CORS_ORIGINS};
    env.LINKEDIN_CLIENT_ID = 'client-id';
    env.LINKEDIN_CLIENT_SECRET = 'client-secret';
    env.CORS_ORIGINS = 'http://localhost:3001,http://localhost:3000';
    try {
      const start = (origin: string) =>
        as(owner.userId).post('/api/social-accounts/connect/linkedin', {returnTo: 'settings'}).set('Origin', origin);
      const finish = async (res: request.Response) => {
        const state = new URL(res.body.url).searchParams.get('state')!;
        const cb = await request(app).get(
          `/api/social-accounts/oauth/linkedin/callback?error=user_cancelled&state=${encodeURIComponent(state)}`
        );
        return cb.headers.location as string;
      };
      expect(await finish(await start('http://localhost:3000'))).toMatch(/^http:\/\/localhost:3000\/settings\?/);
      // An address outside the allow-list never becomes a redirect target.
      expect(await finish(await start('https://evil.example'))).toMatch(
        new RegExp(`^${env.FRONTEND_URL.replace(/\/+$/, '')}/settings\\?`)
      );
    } finally {
      env.LINKEDIN_CLIENT_ID = saved.id;
      env.LINKEDIN_CLIENT_SECRET = saved.secret;
      env.CORS_ORIGINS = saved.cors;
    }
  });

  it('sends a sign-in started from Settings back to Settings', async () => {
    const owner = await member();
    const saved = {id: env.LINKEDIN_CLIENT_ID, secret: env.LINKEDIN_CLIENT_SECRET};
    env.LINKEDIN_CLIENT_ID = 'client-id';
    env.LINKEDIN_CLIENT_SECRET = 'client-secret';
    try {
      const res = await as(owner.userId).post('/api/social-accounts/connect/linkedin', {returnTo: 'settings'});
      const state = new URL(res.body.url).searchParams.get('state')!;
      // The person cancels on LinkedIn's page.
      const callback = await request(app).get(
        `/api/social-accounts/oauth/linkedin/callback?error=user_cancelled&state=${encodeURIComponent(state)}`
      );
      expect(callback.headers.location).toContain('/settings?tab=accounts&');
      expect(callback.headers.location).toContain('social=error');
    } finally {
      env.LINKEDIN_CLIENT_ID = saved.id;
      env.LINKEDIN_CLIENT_SECRET = saved.secret;
    }
  });

  it('asks Facebook only for Page permissions, or uses a login configuration', async () => {
    const owner = await member();
    const saved = {id: env.META_APP_ID, secret: env.META_APP_SECRET, config: env.META_LOGIN_CONFIG_ID};
    env.META_APP_ID = 'app-id';
    env.META_APP_SECRET = 'app-secret';
    try {
      const res = await as(owner.userId).post('/api/social-accounts/connect/facebook');
      const url = new URL(res.body.url);
      expect(url.hostname).toBe('www.facebook.com');
      const scope = url.searchParams.get('scope') ?? '';
      expect(scope).toContain('pages_manage_posts');
      // By default Facebook asks only for Page permissions: a Meta app without
      // the Instagram ones would otherwise refuse the whole sign-in.
      expect(scope).not.toContain('instagram');

      // Switched on, linked Instagram accounts come along with Facebook.
      env.META_FACEBOOK_INCLUDES_INSTAGRAM = 'true';
      const withIg = new URL((await as(owner.userId).post('/api/social-accounts/connect/facebook')).body.url);
      expect(withIg.searchParams.get('scope')).toContain('instagram_content_publish');
      // ...unless Instagram is turned off.
      env.INSTAGRAM_MODE = 'disabled';
      const off = new URL((await as(owner.userId).post('/api/social-accounts/connect/facebook')).body.url);
      expect(off.searchParams.get('scope')).not.toContain('instagram');
      env.INSTAGRAM_MODE = undefined;
      env.META_FACEBOOK_INCLUDES_INSTAGRAM = undefined;

      env.META_LOGIN_CONFIG_ID = 'cfg-123';
      const withConfig = new URL((await as(owner.userId).post('/api/social-accounts/connect/facebook')).body.url);
      expect(withConfig.searchParams.get('config_id')).toBe('cfg-123');
      expect(withConfig.searchParams.get('scope')).toBeNull();
    } finally {
      env.META_APP_ID = saved.id;
      env.META_APP_SECRET = saved.secret;
      env.META_LOGIN_CONFIG_ID = saved.config;
    }
  });

  it('lets only the connector or the workspace owner disconnect', async () => {
    const owner = await member();
    const teammate = await member(owner.workspaceId);
    const connected = await as(owner.userId).post('/api/social-accounts/connect/facebook', {demo: true});
    const id = connected.body.account.id;
    expect((await as(teammate.userId).del(`/api/social-accounts/${id}`)).status).toBe(403);
    expect((await as(owner.userId).del(`/api/social-accounts/${id}`)).status).toBe(204);
  });
});

describe('scheduling and publishing (dry run)', () => {
  it('reports platforms that cannot be scheduled and queues the rest', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('p1', ['linkedin', 'instagram', 'tiktok']));

    const res = await api.post('/api/social-posts/p1/schedule', {
      scheduledDate: '2030-01-15',
      scheduledTime: '09:30',
      timezone: 'Asia/Manila'
    });
    expect(res.status).toBe(200);
    expect(res.body.scheduledAt).toBe('2030-01-15T01:30:00.000Z');
    expect(res.body.jobsCreated).toHaveLength(1);
    const byPlatform = Object.fromEntries(
      res.body.validation.map((v: {platform: string; errors: string[]}) => [v.platform, v.errors])
    );
    expect(byPlatform.linkedin).toEqual([]);
    expect(byPlatform.instagram.join(' ')).toMatch(/Connect a Instagram account|image or a video/);
    expect(byPlatform.tiktok.join(' ')).toMatch(/video/);
    expect(res.body.post.status).toBe('scheduled');
  });

  it('posts to the account picked for a platform when several are connected', async () => {
    const owner = await member();
    const api = as(owner.userId);
    const [first, second] = await SocialAccountModel.create(
      ['Page One', 'Page Two'].map((name, i) => ({
        workspaceId: owner.workspaceId,
        platform: 'facebook',
        platformAccountId: `page-${i}`,
        accountType: 'page',
        accountName: name,
        accessTokenEnc: 'unused',
        demo: true,
        connectedBy: owner.userId
      }))
    );
    const post = draft('pick', ['facebook']);
    post.platforms[0] = {...post.platforms[0], accountId: second._id.toString()} as typeof post.platforms[0];
    await api.post('/api/social-posts', post);
    await api.post('/api/social-posts/pick/schedule', {scheduledDate: '2030-01-01', scheduledTime: '10:00'});

    const job = await PublishingJobModel.findOne({socialPostId: 'pick'});
    expect(job?.accountId?.toString()).toBe(second._id.toString());
    expect(job?.accountId?.toString()).not.toBe(first._id.toString());
  });

  it('publishes a due post through the sweep and records the simulated result', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('p2', ['linkedin']));
    // A time in the past publishes right away.
    await api.post('/api/social-posts/p2/schedule', {scheduledDate: '2020-01-01', scheduledTime: '08:00'});

    await publishDueJobs();

    const post = (await api.get('/api/social-posts/p2')).body.post;
    expect(post.status).toBe('posted');
    expect(post.platforms[0]).toMatchObject({status: 'posted', dryRun: true});
    expect(post.platforms[0].externalPostId).toMatch(/^dryrun_linkedin_/);

    const jobs = (await api.get('/api/publishing-jobs?socialPostId=p2')).body.jobs;
    expect(jobs[0].status).toBe('completed');

    // Running again does not publish twice.
    await publishDueJobs();
    expect(await PublishingJobModel.countDocuments({status: 'completed'})).toBe(1);
  });

  it('cancels queued jobs, and moving a post back to drafts unschedules it', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('p3', ['linkedin']));
    await api.post('/api/social-posts', draft('p4', ['linkedin']));
    await api.post('/api/social-posts/p3/schedule', {scheduledDate: '2030-05-01'});
    await api.post('/api/social-posts/p4/schedule', {scheduledDate: '2030-05-01'});

    const cancelled = await api.post('/api/social-posts/p3/cancel', {});
    expect(cancelled.body.post.status).toBe('cancelled');

    const back = await api.put('/api/social-posts/p4', {status: 'draft'});
    expect(back.body.post.status).toBe('draft');
    expect(back.body.post.platforms[0].status).toBe('pending');
    expect(await PublishingJobModel.countDocuments({status: 'queued'})).toBe(0);
  });

  it('retries a failed platform', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('p5', ['linkedin']));
    await api.post('/api/social-posts/p5/schedule', {scheduledDate: '2020-01-01'});
    // Make the content invalid after scheduling, so publishing fails for good.
    await SocialPostModel.updateOne({id: 'p5'}, {$set: {caption: 'x'.repeat(3001)}});
    await publishDueJobs();
    expect((await api.get('/api/social-posts/p5')).body.post.status).toBe('failed');

    await SocialPostModel.updateOne({id: 'p5'}, {$set: {caption: 'fixed'}});
    const retried = await api.post('/api/social-posts/p5/retry', {});
    expect(retried.body.retried).toEqual(['linkedin']);
    await publishDueJobs();
    expect((await api.get('/api/social-posts/p5')).body.post.status).toBe('posted');
  });

  it('keeps one live job per platform when two schedules race, and refuses to reschedule mid-publish', async () => {
    await PublishingJobModel.createIndexes();
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('race', ['linkedin']));

    const body = {scheduledDate: '2030-03-01', scheduledTime: '10:00'};
    const results = await Promise.all([
      api.post('/api/social-posts/race/schedule', body),
      api.post('/api/social-posts/race/schedule', body)
    ]);
    for (const res of results) expect([200, 409]).toContain(res.status);
    expect(await PublishingJobModel.countDocuments({socialPostId: 'race', status: 'queued'})).toBe(1);

    await PublishingJobModel.updateOne({socialPostId: 'race', status: 'queued'}, {$set: {status: 'publishing'}});
    const again = await api.post('/api/social-posts/race/schedule', body);
    expect(again.status).toBe(409);
    expect(await PublishingJobModel.countDocuments({socialPostId: 'race', status: {$in: ['queued', 'publishing']}})).toBe(1);
  });

  it('marks a job cut off mid-publish as failed instead of publishing it again', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('cut', ['linkedin']));
    await api.post('/api/social-posts/cut/schedule', {scheduledDate: '2020-01-01'});
    // The function died after the platform call: the job is still "publishing" 20 minutes later.
    await PublishingJobModel.updateOne(
      {socialPostId: 'cut'},
      {$set: {status: 'publishing', lockedAt: new Date(Date.now() - 20 * 60_000)}}
    );

    await publishDueJobs();

    const job = await PublishingJobModel.findOne({socialPostId: 'cut'});
    expect(job?.status).toBe('failed');
    expect(job?.errorCode).toBe('INTERRUPTED');
    const post = (await api.get('/api/social-posts/cut')).body.post;
    expect(post.status).toBe('failed');
    expect(post.platforms[0].error).toMatch(/may already be live/);
    expect(post.platforms[0].externalPostId).toBeUndefined();
  });

  it('keeps the published result when a "post now" job finishes before scheduling returns', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('now', ['linkedin']));
    // QStash delivering instantly: the job runs inside the enqueue call.
    const spy = jest.spyOn(qstash, 'enqueuePublish').mockImplementation(async jobId => {
      await runPublishingJob(jobId);
      return null;
    });
    try {
      await api.post('/api/social-posts/now/schedule', {scheduledDate: '2020-01-01'});
    } finally {
      spy.mockRestore();
    }
    const post = (await api.get('/api/social-posts/now')).body.post;
    expect(post.status).toBe('posted');
    expect(post.platforms[0].status).toBe('posted');
  });

  it('keeps sweeping until nothing is due', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    for (let i = 0; i < 3; i += 1) {
      await api.post('/api/social-posts', draft(`many-${i}`, ['linkedin']));
      await api.post(`/api/social-posts/many-${i}/schedule`, {scheduledDate: '2020-01-01'});
    }
    // A batch of 2 used to leave the third job for the next day's run.
    const result = await publishDueJobs(2);
    expect(result.processed).toBe(3);
    expect(await PublishingJobModel.countDocuments({status: 'completed'})).toBe(3);
  });

  it('re-scheduling a partly published post queues only the platforms not yet posted', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await SocialAccountModel.create({
      workspaceId: owner.workspaceId,
      platform: 'facebook',
      platformAccountId: 'page-1',
      accountType: 'page',
      accountName: 'Page',
      accessTokenEnc: 'unused',
      demo: true,
      connectedBy: owner.userId
    });
    await api.post('/api/social-posts', draft('again', ['linkedin', 'facebook']));
    await api.post('/api/social-posts/again/schedule', {scheduledDate: '2020-01-01'});
    await publishDueJobs();
    await SocialPostModel.updateOne({id: 'again', 'platforms.platform': 'facebook'}, {$set: {'platforms.$.status': 'failed'}});

    const res = await api.post('/api/social-posts/again/schedule', {scheduledDate: '2030-01-01'});
    expect(res.status).toBe(200);
    expect(res.body.jobsCreated).toHaveLength(1);
    const queued = await PublishingJobModel.find({socialPostId: 'again', status: 'queued'});
    expect(queued.map(j => j.platform)).toEqual(['facebook']);
    const linkedin = res.body.post.platforms.find((t: {platform: string}) => t.platform === 'linkedin');
    expect(linkedin.status).toBe('posted');
  });

  it('does not re-queue a post the platform accepted when saving the result fails', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('saved', ['linkedin']));
    await api.post('/api/social-posts/saved/schedule', {scheduledDate: '2020-01-01'});
    const job = await PublishingJobModel.findOne({socialPostId: 'saved'});

    const real = PublishingJobModel.updateOne.bind(PublishingJobModel);
    const spy = jest.spyOn(PublishingJobModel, 'updateOne').mockImplementation(((
      filter: object,
      update: {$set?: {status?: string}}
    ) =>
      update?.$set?.status === 'completed'
        ? {exec: () => Promise.reject(new Error('write failed'))}
        : real(filter, update)) as never);
    try {
      await expect(runPublishingJob(job!._id.toString())).rejects.toThrow('write failed');
    } finally {
      spy.mockRestore();
    }
    // Left "publishing" for the stale-job sweep to flag, never queued to post again.
    expect((await PublishingJobModel.findById(job!._id))?.status).toBe('publishing');
  });

  it('puts a job back in the queue when it fails before reaching the platform', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('early', ['linkedin']));
    await api.post('/api/social-posts/early/schedule', {scheduledDate: '2020-01-01'});
    const job = await PublishingJobModel.findOne({socialPostId: 'early'});

    const spy = jest.spyOn(SocialAccountModel, 'findById').mockImplementationOnce(() => {
      throw new Error('connection reset');
    });
    try {
      await expect(runPublishingJob(job!._id.toString())).rejects.toThrow('connection reset');
    } finally {
      spy.mockRestore();
    }
    expect((await PublishingJobModel.findById(job!._id))?.status).toBe('queued');

    await runPublishingJob(job!._id.toString());
    expect((await api.get('/api/social-posts/early')).body.post.status).toBe('posted');
  });
});

describe('platform requests', () => {
  it('does not retry a post-creating request that timed out', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (_url, init) => {
      await new Promise((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => reject(new Error('This operation was aborted')));
      });
      return new Response();
    });
    try {
      const create = http('https://api.example.test/posts', {method: 'POST', createsPost: true, timeoutMs: 10});
      await expect(create).rejects.toMatchObject({code: 'OUTCOME_UNKNOWN', retryable: false});
      const refresh = http('https://api.example.test/token', {method: 'POST', timeoutMs: 10});
      await expect(refresh).rejects.toMatchObject({code: 'NETWORK_ERROR', retryable: true});
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('does not retry a post-creating request the platform answered with a 5xx', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async () => new Response('busy', {status: 502}));
    try {
      const create = http('https://api.example.test/posts', {method: 'POST', createsPost: true});
      await expect(create).rejects.toMatchObject({code: 'OUTCOME_UNKNOWN', retryable: false});
      // Any other request still hands the 502 to assertOk, which retries it.
      expect((await http('https://api.example.test/token', {method: 'POST'})).status).toBe(502);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('repeating posts', () => {
  it('works out the next date for each repeat setting', () => {
    expect(nextOccurrenceDate('2030-01-15', 'daily')).toBe('2030-01-16');
    expect(nextOccurrenceDate('2030-01-18', 'weekdays')).toBe('2030-01-21'); // Friday -> Monday
    expect(nextOccurrenceDate('2030-01-15', 'weekly')).toBe('2030-01-22');
    expect(nextOccurrenceDate('2030-01-15', 'biweekly')).toBe('2030-01-29');
    expect(nextOccurrenceDate('2030-01-31', 'monthly')).toBe('2030-02-28');
    // Keeps the series' first day of the month instead of drifting to the 28th.
    expect(nextOccurrenceDate('2030-02-28', 'monthly', 31)).toBe('2030-03-31');
    expect(nextOccurrenceDate('2030-12-15', 'monthly')).toBe('2031-01-15');
    expect(nextOccurrenceDate('2030-01-15', 'none')).toBeNull();
  });

  it('schedules the next post on the first upcoming date, without a burst of catch-up posts', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('series', ['linkedin']));
    // Started years ago: the dates in between are skipped, not all posted now.
    await api.post('/api/social-posts/series/schedule', {scheduledDate: '2020-01-01', scheduledTime: '09:00', repeat: 'daily'});

    await publishDueJobs();

    expect((await api.get('/api/social-posts/series')).body.post.status).toBe('posted');
    const posts = await SocialPostModel.find({workspaceId: owner.workspaceId, id: {$ne: 'series'}});
    expect(posts).toHaveLength(1);
    const today = new Date().toISOString().slice(0, 10);
    const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    expect([today, tomorrow]).toContain(posts[0].scheduledDate);
    expect(posts[0]).toMatchObject({id: `series~${posts[0].scheduledDate}`, status: 'scheduled', repeat: 'daily'});
    expect(posts[0].platforms[0].externalPostId).toBeUndefined();
    expect(await PublishingJobModel.countDocuments({socialPostId: posts[0].id, status: 'queued'})).toBe(1);
  });

  it('stops the series after its end date', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('ending', ['linkedin']));
    await api.post('/api/social-posts/ending/schedule', {scheduledDate: '2020-01-01', repeat: 'weekly', repeatUntil: '2020-02-01'});

    await publishDueJobs();

    expect((await api.get('/api/social-posts/ending')).body.post.status).toBe('posted');
    expect(await SocialPostModel.countDocuments({workspaceId: owner.workspaceId})).toBe(1);
  });
});

describe('failed posts', () => {
  it('tells the author in their notifications', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/linkedin', {demo: true});
    await api.post('/api/social-posts', draft('doomed', ['linkedin']));
    await api.post('/api/social-posts/doomed/schedule', {scheduledDate: '2020-01-01'});
    // Invalid content fails for good, with no retries.
    await SocialPostModel.updateOne({id: 'doomed'}, {$set: {caption: 'x'.repeat(3001)}});
    await publishDueJobs();

    expect(await NotificationModel.countDocuments({userId: owner.userId, type: 'post_failed'})).toBe(1);
    const list = (await api.get('/api/notifications')).body.notifications;
    expect(list[0]).toMatchObject({type: 'post_failed', postId: 'doomed', boardId: null});
    expect(list[0].snippet).toMatch(/could not be published to LinkedIn/);
  });
});

describe('reminder accounts (post it yourself)', () => {
  it('hands the post back at its time, then records it as posted by hand', async () => {
    const owner = await member();
    const api = as(owner.userId);
    const added = await api.post('/api/social-accounts/reminder/facebook', {name: 'My personal profile'});
    expect(added.status).toBe(201);
    expect(added.body.account).toMatchObject({accountType: 'reminder', accountName: 'My personal profile', demo: false});

    const post = draft('mine', ['facebook']);
    post.platforms[0] = {...post.platforms[0], accountId: added.body.account.id} as typeof post.platforms[0];
    await api.post('/api/social-posts', post);
    const scheduled = await api.post('/api/social-posts/mine/schedule', {scheduledDate: '2020-01-01', scheduledTime: '09:00'});
    expect(scheduled.body.jobsCreated).toHaveLength(1);

    await publishDueJobs();
    let saved = (await api.get('/api/social-posts/mine')).body.post;
    expect(saved.platforms[0].status).toBe('reminder');
    expect(saved.platforms[0].externalPostId).toBeUndefined();
    expect(saved.status).toBe('scheduled');

    const marked = await api.post('/api/social-posts/mine/mark-posted', {
      platform: 'facebook',
      url: 'https://www.facebook.com/me/posts/1'
    });
    expect(marked.status).toBe(200);
    saved = marked.body.post;
    expect(saved.status).toBe('posted');
    expect(saved.platforms[0]).toMatchObject({status: 'posted', manual: true, publishedUrl: 'https://www.facebook.com/me/posts/1'});

    // Marking twice is refused.
    expect((await api.post('/api/social-posts/mine/mark-posted', {platform: 'facebook'})).status).toBe(409);
  });

  it('skips the platform API content rules for a hand-posted target', async () => {
    const owner = await member();
    const api = as(owner.userId);
    const added = await api.post('/api/social-accounts/reminder/instagram', {name: 'My Instagram'});
    const post = draft('text-only', ['instagram']);
    post.platforms[0] = {...post.platforms[0], accountId: added.body.account.id} as typeof post.platforms[0];
    await api.post('/api/social-posts', post);
    // Instagram's API needs an image; posting by hand does not.
    const res = await api.post('/api/social-posts/text-only/schedule', {scheduledDate: '2030-01-01'});
    expect(res.body.validation[0]).toMatchObject({platform: 'instagram', valid: true});
  });
});

describe('Instagram Login (accounts not linked to Facebook)', () => {
  it('refuses until the Instagram app keys are set, then signs in with Instagram itself', async () => {
    const owner = await member();
    const refused = await as(owner.userId).post('/api/social-accounts/connect/instagram', {via: 'instagram'});
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe('PLATFORM_NOT_CONFIGURED');

    env.INSTAGRAM_APP_ID = 'ig-app';
    env.INSTAGRAM_APP_SECRET = 'ig-secret';
    try {
      const res = await as(owner.userId).post('/api/social-accounts/connect/instagram', {via: 'instagram'});
      const url = new URL(res.body.url);
      expect(url.hostname).toBe('www.instagram.com');
      expect(url.pathname).toBe('/oauth/authorize');
      expect(url.searchParams.get('client_id')).toBe('ig-app');
      expect(url.searchParams.get('scope')).toBe('instagram_business_basic,instagram_business_content_publish');
      expect(url.searchParams.get('enable_fb_login')).toBe('false');
      expect(url.searchParams.get('redirect_uri')).toMatch(/\/api\/social-accounts\/oauth\/instagram\/callback$/);

      // A cancelled Instagram sign-in comes back as an error message.
      const cb = await request(app).get(
        `/api/social-accounts/oauth/instagram/callback?error=access_denied&error_description=Cancelled&state=${encodeURIComponent(url.searchParams.get('state')!)}`
      );
      expect(cb.headers.location).toContain('social=error');
    } finally {
      env.INSTAGRAM_APP_ID = undefined;
      env.INSTAGRAM_APP_SECRET = undefined;
    }
  });

  it('uses Unified login (Facebook dialog with the Instagram configuration) on newer Meta apps', async () => {
    const owner = await member();
    env.META_APP_ID = 'meta-app';
    env.META_APP_SECRET = 'meta-secret';
    env.META_INSTAGRAM_UNIFIED_CONFIG_ID = 'cfg-ig';
    try {
      const res = await as(owner.userId).post('/api/social-accounts/connect/instagram', {via: 'instagram'});
      expect(res.status).toBe(200);
      const url = new URL(res.body.url);
      expect(url.hostname).toBe('www.facebook.com');
      expect(url.pathname).toMatch(/\/dialog\/oauth$/);
      expect(url.searchParams.get('config_id')).toBe('cfg-ig');
      expect(url.searchParams.get('override_default_response_type')).toBe('true');
      expect(url.searchParams.get('scope')).toBeNull();
      expect(url.searchParams.get('redirect_uri')).toMatch(/\/oauth\/instagram\/callback$/);

      // Settings shows "With Instagram" as set up.
      const platforms = await as(owner.userId).get('/api/social-accounts/platforms');
      const ig = platforms.body.platforms.find((p: {platform: string}) => p.platform === 'instagram');
      expect(ig.instagramLoginConfigured).toBe(true);
    } finally {
      env.META_APP_ID = undefined;
      env.META_APP_SECRET = undefined;
      env.META_INSTAGRAM_UNIFIED_CONFIG_ID = undefined;
    }
  });

  it('posts Instagram Login accounts through graph.instagram.com, others through Facebook', () => {
    expect(instagramApiBase('instagram_login')).toMatch(/^https:\/\/graph\.instagram\.com\/v\d/);
    expect(instagramApiBase('business')).toMatch(/^https:\/\/graph\.facebook\.com\/v\d/);
    // Unified login tokens work on graph.facebook.com (graph.instagram.com refuses them).
    expect(instagramApiBase('instagram_unified')).toMatch(/^https:\/\/graph\.facebook\.com\/v\d/);
  });

  it('asks Cloudinary for JPEG, the only image format Instagram accepts', () => {
    const base = 'https://res.cloudinary.com/demo/image/upload/';
    const url = sentUrl('instagram', {storageUrl: `${base}v1/fluely/photo.png`});
    expect(url.startsWith(base)).toBe(true);
    expect(url.endsWith('/v1/fluely/photo.jpg')).toBe(true);
    expect(sentUrl('instagram', {storageUrl: 'https://example.com/a.png'})).toBe('https://example.com/a.png');
  });

  it('renews an Instagram token a week before it expires, without a post needing it', async () => {
    const owner = await member();
    const expiring = new Date(Date.now() + 3 * 24 * 60 * 60 * 1000);
    const account = await SocialAccountModel.create({
      workspaceId: owner.workspaceId,
      platform: 'instagram',
      platformAccountId: '17841400000000000',
      accountType: 'instagram_login',
      accountName: 'Studio',
      accessTokenEnc: encryptForTest('old-token'),
      refreshTokenEnc: encryptForTest('old-token'),
      tokenExpiresAt: expiring,
      connectedBy: owner.userId
    });
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(
      new Response(JSON.stringify({access_token: 'new-token', token_type: 'bearer', expires_in: 5184000}), {status: 200})
    );
    try {
      await socialAccountService.renewExpiringTokens();
      const called = String(fetchSpy.mock.calls[0]?.[0]);
      expect(called).toContain('graph.instagram.com/refresh_access_token');
      expect(called).toContain('grant_type=ig_refresh_token');
      const fresh = await SocialAccountModel.findById(account._id);
      expect(fresh!.tokenExpiresAt!.getTime()).toBeGreaterThan(Date.now() + 59 * 24 * 60 * 60 * 1000);
      expect(fresh!.status).toBe('active');
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('TikTok https redirect', () => {
  afterEach(() => {
    (env as Record<string, unknown>).TIKTOK_REDIRECT_BASE = undefined;
  });

  it('uses the tunnel address for TikTok only', async () => {
    const {redirectUriFor} = await import('../api/services/social/accounts.service');
    (env as Record<string, unknown>).TIKTOK_REDIRECT_BASE = 'https://fluely.example.app';
    expect(redirectUriFor('tiktok')).toBe('https://fluely.example.app/api/social-accounts/oauth/tiktok/callback');
    expect(redirectUriFor('linkedin')).toBe(`${env.API_PUBLIC_URL}/api/social-accounts/oauth/linkedin/callback`);
  });

  it('sends a callback without the sign-in cookie on to the backend address', async () => {
    const {callbackBounceUrl} = await import('../api/services/social/accounts.service');
    const path = '/api/social-accounts/oauth/tiktok/callback?code=abc&state=xyz';
    const home = new URL(env.API_PUBLIC_URL).host;
    expect(callbackBounceUrl('fluely.example.app', path, false)).toBeNull();
    (env as Record<string, unknown>).TIKTOK_REDIRECT_BASE = 'https://fluely.example.app';
    expect(callbackBounceUrl('fluely.example.app', path, false)).toBe(`${env.API_PUBLIC_URL}${path}`);
    expect(callbackBounceUrl('fluely.example.app', path, true)).toBeNull();
    expect(callbackBounceUrl(home, path, false)).toBeNull();
    expect(callbackBounceUrl('other.example.com', path, false)).toBeNull();
  });
});

describe('the file each platform is given', () => {
  const cloud = 'https://res.cloudinary.com/demo';

  it('sends a file the platform takes as it is, untouched', () => {
    const jpg = `${cloud}/image/upload/v1/a.jpg`;
    const mp4 = `${cloud}/video/upload/v1/a.mp4`;
    expect(sentUrl('facebook', {storageUrl: jpg})).toBe(jpg);
    expect(sentUrl('linkedin', {storageUrl: jpg})).toBe(jpg);
    for (const platform of ['facebook', 'instagram', 'tiktok', 'linkedin', 'youtube'] as const) {
      expect(sentUrl(platform, {type: 'video', storageUrl: mp4, size: 90e6})).toBe(mp4);
    }
  });

  it('converts what a platform would refuse', () => {
    expect(sentUrl('facebook', {storageUrl: `${cloud}/image/upload/v1/a.webp`})).toMatch(/v1\/a\.jpg$/);
    expect(sentUrl('linkedin', {type: 'video', storageUrl: `${cloud}/video/upload/v1/a.mov`})).toMatch(/v1\/a\.mp4$/);
  });

  it('refuses a video too big to convert when scheduling, not at its time', () => {
    const video = {id: 'v', type: 'video' as const, name: 'a.mov', storageUrl: `${cloud}/video/upload/v1/a.mov`, size: 50e6, platformCompat: []};
    const content = {text: 'x', hashtags: [], media: [video]};
    expect(validateContent('linkedin', content).join()).toMatch(/has to be an MP4/);
    expect(validateContent('facebook', content)).toEqual([]);
  });

  it('refuses a video under the 75 KB LinkedIn needs, which it would accept and then never show', () => {
    const video = {id: 'v', type: 'video' as const, name: 'a.mp4', storageUrl: `${cloud}/video/upload/v1/a.mp4`, size: 29_414, platformCompat: []};
    const errors = (platform: 'linkedin' | 'facebook', size: number) =>
      validateContent(platform, {text: 'x', hashtags: [], media: [{...video, size}]});
    expect(errors('linkedin', 29_414)).toEqual(['LinkedIn videos must be at least 75 KB']);
    expect(errors('linkedin', 75 * 1024)).toEqual([]);
    expect(errors('facebook', 29_414)).toEqual([]);
  });

  it('accepts one video or several photos on TikTok and LinkedIn, but not a mix', () => {
    const photo = {id: 'p', type: 'image' as const, name: 'a.jpg', storageUrl: `${cloud}/image/upload/v1/a.jpg`, size: 100_000, platformCompat: []};
    const video = {...photo, id: 'v', type: 'video' as const, name: 'a.mp4', storageUrl: `${cloud}/video/upload/v1/a.mp4`};
    const check = (platform: 'tiktok' | 'linkedin', media: (typeof photo | typeof video)[]) =>
      validateContent(platform, {text: 'x', hashtags: [], media});
    for (const platform of ['tiktok', 'linkedin'] as const) {
      expect(check(platform, [video])).toEqual([]);
      expect(check(platform, [photo, photo])).toEqual([]);
      expect(check(platform, [photo, video]).join()).toMatch(/not both/);
    }
  });

  it('stops a post whose file is gone', async () => {
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, {status: 404}));
    try {
      const media = [{id: 'p', type: 'image' as const, name: 'a.jpg', storageUrl: `${cloud}/image/upload/v1/a.jpg`, size: 1, platformCompat: []}];
      expect((await mediaProblems('facebook', media)).join()).toMatch(/missing or damaged/);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('refuses a download that was cut short', async () => {
    const fetchSpy = jest
      .spyOn(global, 'fetch')
      .mockResolvedValue(new Response(new Uint8Array(10), {status: 200, headers: {'content-length': '20'}}));
    try {
      await expect(downloadMedia(`${cloud}/video/upload/v1/a.mp4`, 'LinkedIn')).rejects.toMatchObject({code: 'MEDIA_INCOMPLETE'});
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('posting a carousel or a video', () => {
  const reply = (body: object, headers: Record<string, string> = {}) =>
    new Response(JSON.stringify(body), {status: 200, headers});
  const item = (id: string, type: 'image' | 'video') => ({
    id, type, name: id, storageUrl: `https://res.cloudinary.com/demo/${type}/upload/${id}`, size: 10, platformCompat: []
  });
  const publishInput = (media: ReturnType<typeof item>[]) => ({
    account: {platformAccountId: 'acc', accountType: 'business', accessToken: 'tok'},
    content: {title: 'T', text: 'Caption', hashtags: [], visibility: 'public' as const, media}
  });

  it('uploads a LinkedIn video in the parts it asks for, then posts it', async () => {
    const parts: number[] = [];
    let post: {content?: {media?: {id: string}}} = {};
    let finalized = '';
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('cloudinary')) return new Response(new Uint8Array(10), {status: 200});
      if (url.includes('initializeUpload')) {
        return reply({value: {video: 'urn:li:video:1', uploadToken: '', uploadInstructions: [
          {uploadUrl: 'https://up.test/1', firstByte: 0, lastByte: 5},
          {uploadUrl: 'https://up.test/2', firstByte: 6, lastByte: 9}
        ]}});
      }
      if (url.includes('up.test')) {
        parts.push((init?.body as Uint8Array).length);
        return new Response(null, {status: 200, headers: {etag: `"e${parts.length}"`}});
      }
      if (url.includes('finalizeUpload')) {
        finalized = String(init?.body);
        return new Response(null, {status: 200});
      }
      if (url.includes('/rest/videos/')) return reply({status: 'AVAILABLE'});
      if (url.includes('/rest/posts')) {
        post = JSON.parse(String(init?.body));
        return new Response(null, {status: 201, headers: {'x-restli-id': 'urn:li:share:9'}});
      }
      throw new Error(`unexpected ${url}`);
    });
    try {
      const result = await linkedinProvider.publish(publishInput([item('a.mp4', 'video')]));
      expect(parts).toEqual([6, 4]);
      expect(JSON.parse(finalized).finalizeUploadRequest.uploadedPartIds).toEqual(['e1', 'e2']);
      expect(post.content?.media?.id).toBe('urn:li:video:1');
      expect(result.externalPostId).toBe('urn:li:share:9');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('keeps the slides of an Instagram carousel in order', async () => {
    let children = '';
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const body = new URLSearchParams(String(init?.body ?? ''));
      if (url.includes('media_publish')) return reply({id: 'post'});
      if (url.endsWith('/media')) {
        if (body.get('media_type') === 'CAROUSEL') {
          children = body.get('children') ?? '';
          return reply({id: 'carousel'});
        }
        // The first slide answers last.
        const file = (body.get('image_url') ?? body.get('video_url') ?? '').split('/').pop() ?? '';
        await new Promise(resolve => setTimeout(resolve, file === 'a.jpg' ? 30 : 0));
        return reply({id: file});
      }
      return reply({status_code: 'FINISHED', permalink: 'https://instagram.test/p/1'});
    });
    try {
      await publishToInstagram(publishInput([item('a.jpg', 'image'), item('b.mp4', 'video'), item('c.jpg', 'image')]));
      expect(children).toBe('a.jpg,b.mp4,c.jpg');
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('gives TikTok its photos from our own domain, in order', async () => {
    let source: {photo_images?: string[]; source?: string} = {};
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('creator_info')) return reply({data: {privacy_level_options: ['SELF_ONLY']}, error: {code: 'ok'}});
      if (url.includes('/content/init/')) {
        source = JSON.parse(String(init?.body)).source_info;
        return reply({data: {publish_id: 'p1'}, error: {code: 'ok'}});
      }
      if (url.includes('status/fetch')) return reply({data: {status: 'PUBLISH_COMPLETE'}, error: {code: 'ok'}});
      throw new Error(`unexpected ${url}`);
    });
    try {
      await tiktokProvider.publish(publishInput([item('a.jpg', 'image'), item('b.jpg', 'image')]));
      expect(source.source).toBe('PULL_FROM_URL');
      expect(source.photo_images?.map(u => u.replace(/^.*\/social-media/, ''))).toEqual(['/image/upload/a.jpg', '/image/upload/b.jpg']);
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('a saved post going out for real', () => {
  const video = {
    id: 'v1', type: 'video', name: 'clip.mp4', storageUrl: 'https://res.cloudinary.com/demo/video/upload/clip.mp4',
    size: 200_000, duration: 8, platformCompat: []
  };
  const second = {...image, id: 'm2', storageUrl: 'https://res.cloudinary.com/demo/image/upload/second.jpg'};

  /** Schedules through the API, publishes from the database, and returns every call made to the platform. */
  async function publishSaved(platform: 'facebook' | 'linkedin', media: object[]) {
    const owner = await member();
    const api = as(owner.userId);
    await api.post(`/api/social-accounts/connect/${platform}`, {demo: true});
    await SocialAccountModel.updateMany({}, {$set: {demo: false, accessTokenEnc: encryptForTest('tok'), tokenExpiresAt: null}});
    const calls: {url: string; body: string}[] = [];
    const reply = (body: object) => new Response(JSON.stringify(body), {status: 200});
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      if (url.includes('cloudinary')) return new Response(init?.method === 'HEAD' ? null : new Uint8Array(10), {status: 200});
      calls.push({url, body: String(init?.body ?? '')});
      if (url.includes('/rest/videos?action=initializeUpload')) {
        return reply({value: {video: 'urn:li:video:1', uploadInstructions: [{uploadUrl: 'https://up.test/1', firstByte: 0, lastByte: 9}]}});
      }
      if (url.includes('/rest/images')) return reply({value: {image: 'urn:li:image:1', uploadUrl: 'https://up.test/i'}});
      if (url.includes('/rest/videos/')) return reply({status: 'AVAILABLE'});
      if (url.endsWith('/rest/posts')) return new Response(null, {status: 201, headers: {'x-restli-id': 'urn:li:share:9'}});
      if (url.includes('graph.facebook.com')) return reply({id: '1', status: {video_status: 'ready'}});
      return reply({});
    });
    const mode = `${platform.toUpperCase()}_MODE`;
    try {
      await api.post('/api/social-posts', draft('live', [platform], media));
      const when = new Date(Date.now() + 3600_000).toISOString();
      const scheduled = await api.post('/api/social-posts/live/schedule', {
        scheduledDate: when.slice(0, 10), scheduledTime: when.slice(11, 16), timezone: 'UTC'
      });
      expect(scheduled.body.jobsCreated).toHaveLength(1);
      await PublishingJobModel.updateMany({}, {$set: {runAt: new Date()}});
      (env as Record<string, unknown>)[mode] = 'live';
      const job = await PublishingJobModel.findOne().exec();
      expect(await runPublishingJob(job!._id.toString())).toEqual({status: 'completed'});
      return calls;
    } finally {
      (env as Record<string, unknown>)[mode] = undefined;
      fetchSpy.mockRestore();
    }
  }

  it('sends a video to LinkedIn as a video, not as an image', async () => {
    const calls = await publishSaved('linkedin', [video]);
    expect(calls.some(c => c.url.includes('/rest/images'))).toBe(false);
    const post = JSON.parse(calls.find(c => c.url.endsWith('/rest/posts'))!.body);
    expect(post.content.media.id).toBe('urn:li:video:1');
    expect(post.commentary).toBe('We launched');
  });

  it('sends a video to Facebook as a video', async () => {
    const calls = await publishSaved('facebook', [video]);
    expect(calls.find(c => c.url.endsWith('/videos'))?.body).toContain(encodeURIComponent(video.storageUrl));
  });

  it('attaches every photo of a carousel on Facebook', async () => {
    const calls = await publishSaved('facebook', [image, second]);
    expect(calls.filter(c => c.url.endsWith('/photos'))).toHaveLength(2);
    expect(decodeURIComponent(calls.find(c => c.url.endsWith('/feed'))!.body)).toMatch(/attached_media\[0\].*attached_media\[1\]/);
  });
});

describe('preview before scheduling', () => {
  it('shows the final text, the account and what would stop the post, without saving anything', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/facebook', {demo: true});
    const fetchSpy = jest.spyOn(global, 'fetch').mockResolvedValue(new Response(null, {status: 200}));
    try {
      const {title, caption, platforms, media} = draft('p', ['facebook', 'tiktok'], [image]);
      const res = await api.post('/api/social-posts/preview', {title, caption, platforms, media});
      expect(res.status).toBe(200);
      const [facebook, tiktok] = res.body.previews;
      expect(facebook).toMatchObject({platform: 'facebook', text: 'We launched', simulated: true, errors: []});
      expect(facebook.media).toEqual([{type: 'image', url: image.storageUrl, name: 'photo.jpg'}]);
      expect(tiktok.errors.join()).toMatch(/Connect a TikTok account/);
      expect(await SocialPostModel.countDocuments()).toBe(0);
    } finally {
      fetchSpy.mockRestore();
    }
  });

  it('refuses demo accounts once a platform is live', async () => {
    const owner = await member();
    const api = as(owner.userId);
    await api.post('/api/social-accounts/connect/facebook', {demo: true});
    (env as Record<string, unknown>).FACEBOOK_MODE = 'live';
    try {
      const {title, caption, platforms, media} = draft('p', ['facebook']);
      const res = await api.post('/api/social-posts/preview', {title, caption, platforms, media});
      expect(res.body.previews[0].errors.join()).toMatch(/this one is a demo/);
      expect((await api.post('/api/social-accounts/connect/facebook', {demo: true})).status).toBe(400);
    } finally {
      (env as Record<string, unknown>).FACEBOOK_MODE = undefined;
    }
  });
});

describe('TikTok posting rules', () => {
  it('posts privately when the wanted privacy is not allowed for this creator', () => {
    expect(pickTikTokPrivacy('PUBLIC_TO_EVERYONE', ['SELF_ONLY'])).toBe('SELF_ONLY');
    expect(pickTikTokPrivacy('PUBLIC_TO_EVERYONE', ['PUBLIC_TO_EVERYONE', 'SELF_ONLY'])).toBe('PUBLIC_TO_EVERYONE');
    expect(pickTikTokPrivacy('SELF_ONLY', ['PUBLIC_TO_EVERYONE'])).toBeNull();
  });

  it('explains the unaudited-app refusal in plain language', () => {
    const raw = new ProviderError('TikTok: Please review our integration guidelines [unaudited_client_can_only_post_to_private_accounts] (HTTP 403)', 'FORBIDDEN', false);
    const explained = explainTikTokError(raw) as ProviderError;
    expect(explained.message).toMatch(/Set the TikTok account to private/);
    expect(explained.retryable).toBe(false);
  });

  it('asks for creator info, uploads the video and checks the result', async () => {
    const calls: {url: string; body?: string}[] = [];
    const reply = (body: object) => new Response(JSON.stringify(body), {status: 200});
    const fetchSpy = jest.spyOn(global, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      calls.push({url, body: typeof init?.body === 'string' ? init.body : undefined});
      if (url.includes('creator_info')) {
        return reply({data: {privacy_level_options: ['SELF_ONLY'], comment_disabled: true, max_video_post_duration_sec: 600}, error: {code: 'ok'}});
      }
      if (url.includes('cloudinary')) return new Response(new Uint8Array(1024), {status: 200, headers: {'content-type': 'video/mp4'}});
      if (url.includes('/video/init/')) return reply({data: {publish_id: 'v_pub_1', upload_url: 'https://upload.tiktok.test/x'}, error: {code: 'ok'}});
      if (url.includes('upload.tiktok.test')) return new Response(null, {status: 201});
      if (url.includes('status/fetch')) return reply({data: {status: 'PUBLISH_COMPLETE'}, error: {code: 'ok'}});
      throw new Error(`unexpected ${url}`);
    });
    try {
      const result = await tiktokProvider.publish({
        account: {platformAccountId: 'open-1', accountType: 'creator', accessToken: 'tok'},
        content: {
          title: 'Clip',
          text: 'Caption',
          hashtags: [],
          visibility: 'public',
          media: [{id: 'v', type: 'video', name: 'v.mp4', storageUrl: 'https://res.cloudinary.com/demo/video/upload/v.mp4', size: 1024, duration: 30, platformCompat: []}]
        }
      });
      expect(result.externalPostId).toBe('v_pub_1');
      expect(calls[0].url).toContain('/post/publish/creator_info/query/');
      const init = JSON.parse(calls.find(c => c.url.includes('/video/init/'))!.body!);
      // Only what this creator allows is used, and their own settings are respected.
      expect(init.post_info.privacy_level).toBe('SELF_ONLY');
      expect(init.post_info.disable_comment).toBe(true);
      expect(init.source_info).toMatchObject({source: 'FILE_UPLOAD', video_size: 1024, chunk_size: 1024, total_chunk_count: 1});
    } finally {
      fetchSpy.mockRestore();
    }
  });
});

describe('QStash webhook', () => {
  const body = JSON.stringify({jobId: new Types.ObjectId().toString()});
  const sign = (key: string, payload: string) =>
    jwt.sign(
      {
        iss: 'Upstash',
        sub: webhookUrl(),
        body: createHash('sha256').update(payload).digest('base64url')
      },
      key,
      {algorithm: 'HS256', expiresIn: 300}
    );

  afterEach(() => {
    env.QSTASH_CURRENT_SIGNING_KEY = undefined;
  });

  it('refuses unsigned or wrongly signed deliveries', async () => {
    env.QSTASH_CURRENT_SIGNING_KEY = 'signing-key';
    const unsigned = await request(app)
      .post('/api/social-publish/webhook')
      .set('Content-Type', 'application/json')
      .send(body);
    expect(unsigned.status).toBe(401);

    const wrong = await request(app)
      .post('/api/social-publish/webhook')
      .set('Content-Type', 'application/json')
      .set('Upstash-Signature', sign('other-key', body))
      .send(body);
    expect(wrong.status).toBe(401);
  });

  it('accepts a signed delivery without a CSRF token', async () => {
    env.QSTASH_CURRENT_SIGNING_KEY = 'signing-key';
    const res = await request(app)
      .post('/api/social-publish/webhook')
      .set('Content-Type', 'application/json')
      .set('Upstash-Signature', sign('signing-key', body))
      .send(body);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('unknown');
  });
});

describe('helpers', () => {
  it('encrypts tokens at rest', () => {
    const stored = encryptToken('secret-token');
    expect(stored).not.toContain('secret-token');
    expect(decryptToken(stored)).toBe('secret-token');
  });

  it('converts wall-clock time in a zone to UTC, across daylight saving', () => {
    expect(zonedToUtc('2030-07-01', '09:00', 'America/New_York').toISOString()).toBe('2030-07-01T13:00:00.000Z');
    expect(zonedToUtc('2030-01-01', '09:00', 'America/New_York').toISOString()).toBe('2030-01-01T14:00:00.000Z');
  });

  it('appends hashtags that are not already in the caption', () => {
    expect(composeText('Hello #launch', ['launch', '#news'])).toBe('Hello #launch\n\n#news');
  });

  it('turns a Facebook sign-in into Pages plus the Instagram accounts linked to them', () => {
    const pages = [
      {id: 'p1', name: 'Page One', access_token: 'tok1', instagram_business_account: {id: 'ig1', username: 'pageone'}},
      {id: 'p2', name: 'Page Two', access_token: 'tok2'}
    ];
    const accounts = accountsFromPages(pages, ['pages_manage_posts'], true);
    expect(accounts.map(a => [a.platform ?? 'facebook', a.platformAccountId, a.accountName])).toEqual([
      ['facebook', 'p1', 'Page One'],
      ['facebook', 'p2', 'Page Two'],
      ['instagram', 'ig1', 'pageone']
    ]);
    // The Instagram account posts with its Page's token.
    expect(accounts[2].token.accessToken).toBe('tok1');
    expect(accountsFromPages(pages, [], false)).toHaveLength(2);
  });

  it('picks a LinkedIn API version two months back, across the new year', () => {
    expect(linkedinApiVersion(new Date('2026-11-19T12:00:00Z'))).toBe('202609');
    expect(linkedinApiVersion(new Date('2027-01-05T12:00:00Z'))).toBe('202611');
    expect(linkedinApiVersion(new Date('2027-02-28T12:00:00Z'))).toBe('202612');
  });

  it('escapes LinkedIn reserved characters and keeps hashtags clickable', () => {
    expect(toLittleText('Big (news) #launch_day')).toBe('Big \\(news\\) {hashtag|\\#|launch\\_day}');
  });
});
