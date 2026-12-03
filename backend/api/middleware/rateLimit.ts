import rateLimit from 'express-rate-limit';
import type {Request, RequestHandler} from 'express';
import {MongoRateLimitStore} from './rateLimitStore';

const enabled = process.env.RATE_LIMIT_ENABLED !== 'false';
const noop: RequestHandler = (_req, _res, next) => next();

type LimiterOptions = Parameters<typeof rateLimit>[0];

/**
 * In-memory limiter: each server instance counts on its own. Fine for the
 * high-frequency read and poll budgets below, which only cap a runaway signed-in
 * client and would otherwise cost a database write per poll.
 */
function makeLimiter(opts: LimiterOptions): RequestHandler {
  return enabled ? (rateLimit(opts) as RequestHandler) : noop;
}

/**
 * Limiter whose counters live in MongoDB, so the budget holds across every
 * serverless instance. Used where the limit is a security control (brute force,
 * uploads, outbound fetches, writes). `passOnStoreError` lets requests through
 * if the database is briefly unreachable rather than failing every request --
 * those routes need the database to do anything anyway.
 */
function makeSharedLimiter(prefix: string, opts: LimiterOptions): RequestHandler {
  if (!enabled) return noop;
  return rateLimit({
    ...opts,
    store: new MongoRateLimitStore(prefix),
    passOnStoreError: true
  }) as RequestHandler;
}

const rateLimitHandler: RequestHandler = (_req, res) => {
  res.status(429).json({
    success: false,
    code: 'RATE_LIMIT_EXCEEDED',
    message: 'Too many requests. Please try again later.'
  });
};

/**
 * Keys a limiter by the signed-in account when there is one, and by IP address
 * otherwise.
 *
 * Keying on the IP alone made every account behind one address share a single
 * budget. Two people on the same office network -- or, in development, two
 * browsers on `localhost` -- would consume each other's quota. It also let the
 * background pollers drain the allocation a person's own clicks draw from.
 *
 * The limiter runs after `requireAuth` on every protected route, so the account
 * id is available there; public routes (and `/auth/me`, which mounts the
 * limiter before its guard) fall back to the address.
 */
function accountOrIp(req: Request): string {
  const userId = req.auth?.userId;
  return userId ? `user:${userId}` : `ip:${req.ip ?? 'unknown'}`;
}

/**
 * The strictest budget, for rare destructive account actions (deleting the
 * account). Keyed by address.
 */
export const authLimiter = makeSharedLimiter('auth', {
  windowMs: 15 * 60 * 1000,
  max: 5,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/*
 * Pre-auth flows each get their own budget. They used to share `authLimiter`
 * (5 per 15 minutes for sign-up, verification, sign-in and every step of a
 * password reset together), so a couple of mistyped passwords locked a person
 * out of the very reset that would fix it, and successful sign-ins used it up
 * too. All are keyed by address because no account is known yet.
 */

/** Sign-in: only *failed* attempts count, which is what brute force produces. */
export const loginLimiter = makeSharedLimiter('login', {
  windowMs: 15 * 60 * 1000,
  max: 10,
  skipSuccessfulRequests: true,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/** Password reset: request a code, verify it, resend it, set the new password. */
export const passwordResetLimiter = makeSharedLimiter('reset', {
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/** Sign-up and email verification. */
export const signupLimiter = makeSharedLimiter('signup', {
  windowMs: 15 * 60 * 1000,
  max: 10,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * Emails sent to one address (sign-up, resend, forgot password), whatever IP asks: the
 * IP limits alone let many addresses flood one inbox or farm codes for one account.
 */
export const emailRecipientLimiter = makeSharedLimiter('recipient', {
  windowMs: 60 * 60 * 1000,
  max: 5,
  keyGenerator: req => `email:${String(req.body?.email ?? '').trim().toLowerCase()}`,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * Authenticated writes: board/list/card edits, workspace membership, avatar
 * removal, token refresh. Sized for an editing session -- a card drag is one
 * write -- while still capping a runaway client.
 */
export const authActionLimiter = makeSharedLimiter('action', {
  windowMs: 15 * 60 * 1000,
  max: 120,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * Human-paced reads: board lists and structure, activity, media, collaborators.
 * The board page issues one of these each time a remote change is detected, so
 * the ceiling has to sit well above interactive traffic.
 */
export const authReadLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 600,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * Outbound link unfurls. A cache miss performs up to four requests to
 * third-party hosts, so this gets its own small budget instead of the
 * human-paced read allowance.
 */
export const linkPreviewLimiter = makeSharedLimiter('link-preview', {
  windowMs: 15 * 60 * 1000,
  max: 60,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * Background polling reads -- the notification bell and pending invitations.
 * They fire every few seconds on their own, so they get a per-minute allowance
 * instead of spending the human-paced budget above. Sized for several visible
 * tabs on one account.
 */
export const backgroundReadLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

export const uploadLimiter = makeSharedLimiter('upload', {
  windowMs: 15 * 60 * 1000,
  max: 20,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

export const defaultLimiter = makeLimiter({
  windowMs: 15 * 60 * 1000,
  max: 100,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});

/**
 * The live board poll: one request every few seconds per open board. Kept
 * per-minute and separate from the read budget so a busy board cannot rate-limit
 * the structure re-pull it needs to converge.
 */
export const pollLimiter = makeLimiter({
  windowMs: 60 * 1000,
  max: 120,
  keyGenerator: accountOrIp,
  standardHeaders: true,
  legacyHeaders: false,
  handler: rateLimitHandler
});
