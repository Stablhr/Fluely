import {CookieOptions} from 'express';
import jwt from 'jsonwebtoken';
import {Types} from 'mongoose';
import {env} from '../../config/env';
import {ErrorCodes} from '../../constants/errorCodes';
import {PLATFORM_LABELS, REMINDER_ACCOUNT_TYPE, SchedulablePlatform} from '../../constants/social';
import {logger} from '../../logging/logger';
import {SocialAccountDocument, SocialAccountModel} from '../../models/SocialAccount.model';
import {Actor} from '../../utils/actor';
import {createSecureToken, constantTimeEqual} from '../../utils/crypto';
import {ApiError} from '../../utils/error';
import {decryptToken, encryptToken} from '../../utils/tokenCrypto';
import {getProvider, platformMode, platformSummaries} from './providers/registry';
import {ConnectedAccount, ProviderError} from './providers/types';
import {INSTAGRAM_LOGIN_TYPE} from './providers/meta';
import {
  instagramLoginAuthorizeUrl,
  instagramLoginConfigured,
  instagramLoginExchangeCode,
  instagramLoginRefresh
} from './providers/instagramLogin';
import {
  instagramUnifiedAuthorizeUrl,
  instagramUnifiedConfigured,
  instagramUnifiedExchangeCode
} from './providers/instagramUnified';
import {socialWorkspace} from './workspace';

/**
 * Connected accounts and the OAuth flow that creates them.
 *
 * Connect: the signed-in browser asks for an authorize URL. The `state` sent
 * to the platform is a short-lived signed token naming the person, workspace
 * and platform, and its nonce is also set as an httpOnly cookie, so the
 * callback only completes in the browser that started it (no login CSRF).
 * The callback exchanges the code, stores encrypted tokens and redirects back
 * to the planner with the outcome in the query string.
 */

export const OAUTH_COOKIE = `${env.COOKIE_PREFIX ?? 'dc'}_social_oauth`;
const STATE_AUDIENCE = 'social-oauth';
const STATE_TTL_SECONDS = 10 * 60;

export type ConnectReturn = 'planner' | 'settings';
type StateClaims = {
  u: string;
  w: string;
  p: SchedulablePlatform;
  n: string;
  r?: ConnectReturn;
  /** The app address the sign-in started from (one of CORS_ORIGINS). */
  o?: string;
  /**
   * Instagram without a Facebook Page: `instagram` = Instagram Login (older
   * apps, Instagram app id/secret); `unified` = Unified login (newer apps,
   * Facebook Login for Business with the Instagram configuration).
   */
  v?: 'instagram' | 'unified';
};

export type ConnectVia = 'facebook' | 'instagram';

/** The same allow-list `app.ts` gives CORS. */
function allowedOrigins(): string[] {
  return env.CORS_ORIGINS
    ? env.CORS_ORIGINS.split(',').map(o => o.trim().replace(/\/+$/, ''))
    : ['http://localhost:3000', 'https://fluely.vercel.app'];
}

/**
 * The address to send the browser back to: the one the sign-in started from
 * when it is an allowed app address (so a frontend on another port or a
 * preview deployment gets its own page back), else FRONTEND_URL.
 */
export function frontendOrigin(origin: string | undefined): string | undefined {
  const clean = origin?.replace(/\/+$/, '');
  return clean && allowedOrigins().includes(clean) ? clean : undefined;
}

/** Where the browser lands after a sign-in, with the outcome in the query. */
function returnUrl(
  to: ConnectReturn | undefined,
  origin: string | undefined,
  params: Record<string, string>
): string {
  const base = frontendOrigin(origin) ?? env.FRONTEND_URL.replace(/\/+$/, '');
  const path = to === 'settings' ? '/settings?tab=accounts&' : '/content-planner?';
  return `${base}${path}${new URLSearchParams(params)}`;
}

export function oauthCookieOptions(): CookieOptions {
  // The callback is a top-level navigation from the platform's site, which a
  // `strict` cookie would not survive.
  const sameSite = env.COOKIE_SAMESITE === 'none' ? 'none' : 'lax';
  return {
    httpOnly: true,
    secure: env.COOKIE_SECURE === 'true' || sameSite === 'none',
    sameSite,
    path: '/api/social-accounts',
    maxAge: STATE_TTL_SECONDS * 1000
  };
}

export function redirectUriFor(platform: SchedulablePlatform): string {
  const base = platform === 'tiktok' && env.TIKTOK_REDIRECT_BASE ? env.TIKTOK_REDIRECT_BASE : env.API_PUBLIC_URL;
  return `${base}/api/social-accounts/oauth/${platform}/callback`;
}

/**
 * TikTok returns to the https tunnel (TIKTOK_REDIRECT_BASE), where the
 * sign-in cookie set on API_PUBLIC_URL isn't sent. Send the browser on to the
 * same path at API_PUBLIC_URL, where the cookie is. Only for that tunnel.
 */
export function callbackBounceUrl(host: string | undefined, originalUrl: string, hasCookie: boolean): string | null {
  if (hasCookie || !host || !env.TIKTOK_REDIRECT_BASE) return null;
  const tunnel = new URL(env.TIKTOK_REDIRECT_BASE).host.toLowerCase();
  if (host.toLowerCase() !== tunnel || tunnel === new URL(env.API_PUBLIC_URL).host.toLowerCase()) return null;
  return `${env.API_PUBLIC_URL}${originalUrl}`;
}

export function serializeAccount(account: SocialAccountDocument) {
  return {
    _id: account._id.toString(),
    id: account._id.toString(),
    platform: account.platform,
    platformAccountId: account.platformAccountId,
    accountType: account.accountType,
    accountName: account.accountName,
    accountUsername: account.accountUsername,
    profileImageUrl: account.profileImageUrl,
    status: account.status,
    scopes: account.scopes,
    demo: account.demo,
    lastError: account.lastError ?? undefined,
    tokenExpiresAt: account.tokenExpiresAt ?? undefined,
    connectedBy: account.connectedBy.toString(),
    createdAt: account.createdAt,
    updatedAt: account.updatedAt
  };
}

async function saveAccounts(
  workspaceId: Types.ObjectId,
  platform: SchedulablePlatform,
  connectedBy: Types.ObjectId,
  accounts: ConnectedAccount[],
  demo: boolean
) {
  const saved: SocialAccountDocument[] = [];
  for (const account of accounts) {
    const doc = await SocialAccountModel.findOneAndUpdate(
      {workspaceId, platform: account.platform ?? platform, platformAccountId: account.platformAccountId},
      {
        $set: {
          accountType: account.accountType,
          accountName: account.accountName.slice(0, 200),
          accountUsername: account.accountUsername,
          profileImageUrl: account.profileImageUrl,
          accessTokenEnc: encryptToken(account.token.accessToken),
          refreshTokenEnc: account.token.refreshToken ? encryptToken(account.token.refreshToken) : null,
          tokenExpiresAt: account.token.expiresAt ?? null,
          scopes: account.token.scopes,
          status: 'active',
          demo,
          lastError: null,
          connectedBy
        }
      },
      {upsert: true, new: true, setDefaultsOnInsert: true}
    ).exec();
    saved.push(doc as SocialAccountDocument);
  }
  return saved;
}

function assertEnabled(platform: SchedulablePlatform) {
  if (platformMode(platform) === 'disabled') {
    throw new ApiError(400, ErrorCodes.PLATFORM_DISABLED, `${PLATFORM_LABELS[platform]} is turned off`);
  }
}

export const socialAccountService = {
  platforms: platformSummaries,

  async list(actor: Actor) {
    const {workspaceId} = await socialWorkspace(actor);
    const rows = await SocialAccountModel.find({workspaceId}).sort({platform: 1, createdAt: 1}).exec();
    return rows.map(serializeAccount);
  },

  /**
   * Starts connecting a real account: returns the platform's sign-in URL.
   * Refuses when the platform's app keys are not set. With `demo`, creates a
   * demo account instead, so scheduling can be tried end to end.
   */
  async startConnect(
    actor: Actor,
    platform: SchedulablePlatform,
    returnTo: ConnectReturn = 'planner',
    demo = false,
    origin?: string,
    via?: ConnectVia
  ) {
    assertEnabled(platform);
    const {workspaceId} = await socialWorkspace(actor);
    const provider = getProvider(platform);
    const instagramLogin = platform === 'instagram' && via === 'instagram';
    // Older apps have an Instagram app id/secret; newer ones use Unified login.
    const directRoute: 'instagram' | 'unified' | null = !instagramLogin
      ? null
      : instagramLoginConfigured()
        ? 'instagram'
        : instagramUnifiedConfigured()
          ? 'unified'
          : null;

    if (instagramLogin && !demo && !directRoute) {
      throw new ApiError(
        409,
        ErrorCodes.PLATFORM_NOT_CONFIGURED,
        'Connecting with Instagram is not set up yet. Add the Instagram configuration ID (newer Meta apps) or the Instagram app ID and secret to the server.'
      );
    }

    // A real account needs the platform's app keys on the server. Without
    // them, say so: silently creating a demo account looked like a successful
    // connection to a real one.
    if (!demo && !instagramLogin && !provider.isConfigured()) {
      throw new ApiError(
        409,
        ErrorCodes.PLATFORM_NOT_CONFIGURED,
        `${PLATFORM_LABELS[platform]} is not set up yet. Add its app keys to the server to connect a real account.`
      );
    }

    if (demo && platformMode(platform) === 'live') {
      throw new ApiError(400, ErrorCodes.VALIDATION_ERROR, `Connect a real ${PLATFORM_LABELS[platform]} account`);
    }
    if (demo) {
      const [account] = await saveAccounts(
        workspaceId,
        platform,
        actor.actorId,
        [
          {
            platformAccountId: `demo-${platform}-${workspaceId.toString()}`,
            accountType: 'demo',
            accountName: `Demo ${PLATFORM_LABELS[platform]} account`,
            token: {accessToken: 'demo', scopes: []}
          }
        ],
        true
      );
      return {demo: true as const, account: serializeAccount(account)};
    }

    const nonce = createSecureToken(16);
    const claims: StateClaims = {
      u: actor.actorId.toString(),
      w: workspaceId.toString(),
      p: platform,
      n: nonce,
      r: returnTo,
      o: frontendOrigin(origin),
      ...(directRoute ? {v: directRoute} : {})
    };
    const state = jwt.sign(claims, env.JWT_SECRET, {audience: STATE_AUDIENCE, expiresIn: STATE_TTL_SECONDS});
    return {
      demo: false as const,
      nonce,
      url:
        directRoute === 'instagram'
          ? instagramLoginAuthorizeUrl(state, redirectUriFor(platform))
          : directRoute === 'unified'
            ? instagramUnifiedAuthorizeUrl(state, redirectUriFor(platform))
            : provider.authorizeUrl(state, redirectUriFor(platform))
    };
  },

  /**
   * Finishes connecting and returns where to send the browser. Never throws:
   * every failure becomes an error message on the planner page.
   */
  async finishConnect(
    platform: SchedulablePlatform,
    query: {code?: string; state?: string; error?: string; error_description?: string},
    cookieNonce: string | undefined
  ): Promise<string> {
    // Read where to return before anything can fail; an unreadable state
    // falls back to the planner.
    let claims: StateClaims | null = null;
    try {
      claims = jwt.verify(query.state ?? '', env.JWT_SECRET, {audience: STATE_AUDIENCE}) as StateClaims;
    } catch {
      claims = null;
    }
    const back = (params: Record<string, string>) => returnUrl(claims?.r, claims?.o, {platform, ...params});

    if (query.error) {
      return back({social: 'error', message: query.error_description || 'The sign-in was cancelled'});
    }
    if (!claims) {
      return back({social: 'error', message: 'The sign-in link expired. Try connecting again.'});
    }
    if (claims.p !== platform || !cookieNonce || !constantTimeEqual(cookieNonce, claims.n) || !query.code) {
      return back({social: 'error', message: 'This sign-in was started in another browser. Try again here.'});
    }

    try {
      assertEnabled(platform);
      const accounts =
        claims.v === 'instagram'
          ? await instagramLoginExchangeCode(query.code, redirectUriFor(platform))
          : claims.v === 'unified'
            ? await instagramUnifiedExchangeCode(query.code, redirectUriFor(platform))
            : await getProvider(platform).exchangeCode(query.code, redirectUriFor(platform));
      const saved = await saveAccounts(
        new Types.ObjectId(claims.w),
        platform,
        new Types.ObjectId(claims.u),
        accounts,
        false
      );
      // Accounts on other platforms that came with this sign-in (Instagram
      // accounts linked to the Facebook Pages) are reported separately.
      const own = saved.filter(a => a.platform === platform).length;
      const extra = saved.filter(a => a.platform !== platform);
      const params: Record<string, string> = {social: 'connected', count: String(own)};
      if (extra.length > 0) params.also = `${extra[0].platform}:${extra.length}`;
      return back(params);
    } catch (error) {
      logger.warn({err: error, platform}, 'Social account connection failed');
      const message =
        error instanceof ProviderError || error instanceof ApiError
          ? error.message
          : `Could not connect ${PLATFORM_LABELS[platform]}`;
      return back({social: 'error', message});
    }
  },

  /**
   * A reminder account ("My personal profile"): no sign-in, no token. Posts
   * scheduled to it are handed back to the person at their time to post by
   * hand. Used where a platform's API cannot post for them.
   */
  async addReminderAccount(actor: Actor, platform: SchedulablePlatform, name: string) {
    assertEnabled(platform);
    const {workspaceId} = await socialWorkspace(actor);
    const [account] = await saveAccounts(
      workspaceId,
      platform,
      actor.actorId,
      [
        {
          platformAccountId: `reminder-${createSecureToken(9)}`,
          accountType: REMINDER_ACCOUNT_TYPE,
          accountName: name.trim().slice(0, 120) || 'My personal profile',
          token: {accessToken: 'none', scopes: []}
        }
      ],
      false
    );
    return serializeAccount(account);
  },

  /** The person who connected an account, or the workspace owner, can remove it. */
  async disconnect(actor: Actor, accountId: string) {
    const {workspaceId, isOwner} = await socialWorkspace(actor);
    if (!Types.ObjectId.isValid(accountId)) {
      throw new ApiError(404, ErrorCodes.SOCIAL_ACCOUNT_NOT_FOUND, 'Account not found');
    }
    const account = await SocialAccountModel.findOne({_id: accountId, workspaceId}).exec();
    if (!account) throw new ApiError(404, ErrorCodes.SOCIAL_ACCOUNT_NOT_FOUND, 'Account not found');
    if (!isOwner && !account.connectedBy.equals(actor.actorId)) {
      throw new ApiError(403, ErrorCodes.FORBIDDEN, 'Only the person who connected this account or the workspace owner can remove it');
    }
    await account.deleteOne();
  },

  /**
   * Renews Instagram Login tokens that expire within a week, even if no post
   * needs them yet: a token left unrefreshed for 60 days is gone for good.
   * Run by the publishing sweep; failures mark the account for reconnecting.
   */
  async renewExpiringTokens() {
    const soon = new Date(Date.now() + 7 * 24 * 60 * 60 * 1000);
    const rows = await SocialAccountModel.find({
      accountType: INSTAGRAM_LOGIN_TYPE,
      status: 'active',
      tokenExpiresAt: {$lte: soon, $gt: new Date()}
    })
      .limit(20)
      .exec();
    for (const account of rows) {
      try {
        await socialAccountService.accessToken(account);
      } catch (error) {
        logger.warn({err: error, accountId: account._id.toString()}, 'Could not renew an Instagram token');
      }
    }
    return {checked: rows.length};
  },

  /**
   * A usable access token, refreshed when it is about to expire. Marks the
   * account `expired` when it cannot be refreshed, so the UI asks for a
   * reconnect.
   */
  async accessToken(account: SocialAccountDocument): Promise<string> {
    const igLogin = account.accountType === INSTAGRAM_LOGIN_TYPE;
    // Instagram Login tokens are renewed a week early: one that lapses can
    // never be refreshed. Others only when about to expire.
    const soon = Date.now() + (igLogin ? 7 * 24 * 60 * 60 * 1000 : 5 * 60 * 1000);
    const expires = account.tokenExpiresAt?.getTime();
    if (expires === undefined || expires > soon) return decryptToken(account.accessTokenEnc);

    const provider = getProvider(account.platform);
    const refresh = igLogin ? instagramLoginRefresh : provider.refresh;
    // Tokens are issued for 60 days, so the expiry tells the token's age.
    const issuedAt = expires - 60 * 24 * 60 * 60 * 1000;
    if (igLogin && expires > Date.now() && Date.now() - issuedAt < 24 * 60 * 60 * 1000) {
      // Too new to refresh (Instagram needs 24 hours); still valid, so use it.
      return decryptToken(account.accessTokenEnc);
    }
    if (!refresh || !account.refreshTokenEnc) {
      account.status = 'expired';
      account.lastError = 'The sign-in expired. Reconnect the account.';
      await account.save();
      throw new ProviderError(
        `${PLATFORM_LABELS[account.platform]}: the sign-in for ${account.accountName} expired. Reconnect it.`,
        'TOKEN_EXPIRED',
        false,
        true
      );
    }
    const fresh = await refresh(decryptToken(account.refreshTokenEnc));
    account.accessTokenEnc = encryptToken(fresh.accessToken);
    if (fresh.refreshToken) account.refreshTokenEnc = encryptToken(fresh.refreshToken);
    account.tokenExpiresAt = fresh.expiresAt ?? null;
    account.status = 'active';
    account.lastError = null;
    await account.save();
    return fresh.accessToken;
  }
};
