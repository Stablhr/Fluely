import {env} from '../../../config/env';
import {logger} from '../../../logging/logger';
import {downloadMedia, form, http, assertOk, json, sleep} from './http';
import {ConnectedAccount, ProviderError, PublishInput, SocialProvider, TokenSet} from './types';

/**
 * LinkedIn: personal profiles through "Share on LinkedIn" (`w_member_social`),
 * Company Pages through the Community Management API once LinkedIn approves
 * it (`LINKEDIN_ORGANIZATIONS=true`). Posts use the versioned `/rest/posts`
 * API: text, one or more images, or one video.
 */

const NAME = 'LinkedIn';
const MEMBER_SCOPES = ['openid', 'profile', 'w_member_social'];
const ORG_SCOPES = ['w_organization_social', 'r_organization_social', 'rw_organization_admin'];

function scopes() {
  return env.LINKEDIN_ORGANIZATIONS ? [...MEMBER_SCOPES, ...ORG_SCOPES] : MEMBER_SCOPES;
}

/**
 * The `LinkedIn-Version` header (YYYYMM). LinkedIn retires versions in under a
 * year (202510-202512 were gone by November 2026), so a fixed default goes
 * stale. Unless pinned with LINKEDIN_API_VERSION, use the version from two
 * months ago: always released, and months away from retirement.
 */
export function linkedinApiVersion(now = new Date()): string {
  if (env.LINKEDIN_API_VERSION) return env.LINKEDIN_API_VERSION;
  const d = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - 2, 1));
  return `${d.getUTCFullYear()}${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
}

function restHeaders(token: string): Record<string, string> {
  return {
    Authorization: `Bearer ${token}`,
    'LinkedIn-Version': linkedinApiVersion(),
    'X-Restli-Protocol-Version': '2.0.0',
    'Content-Type': 'application/json'
  };
}

/**
 * LinkedIn's post text is "little text": reserved characters must be escaped,
 * and hashtags are written as a template so they stay clickable.
 */
export function toLittleText(text: string): string {
  const escape = (value: string) => value.replace(/[\\|{}@[\]()<>#*_~]/g, ch => `\\${ch}`);
  const hashtag = /(^|\s)#([\p{L}\p{N}_]+)/gu;
  let out = '';
  let last = 0;
  for (const match of text.matchAll(hashtag)) {
    const start = match.index ?? 0;
    out += escape(text.slice(last, start)) + match[1] + `{hashtag|\\#|${escape(match[2])}}`;
    last = start + match[0].length;
  }
  return out + escape(text.slice(last));
}

async function uploadImage(token: string, owner: string, url: string): Promise<string> {
  const init = await json<{value: {uploadUrl: string; image: string}}>(
    'https://api.linkedin.com/rest/images?action=initializeUpload',
    NAME,
    {
      method: 'POST',
      headers: restHeaders(token),
      body: JSON.stringify({initializeUploadRequest: {owner}})
    }
  );
  const {bytes} = await downloadMedia(url, NAME);
  const put = await http(init.value.uploadUrl, {
    method: 'PUT',
    headers: {Authorization: `Bearer ${token}`},
    body: bytes,
    timeoutMs: 120_000
  });
  await assertOk(put, NAME);
  return init.value.image;
}

/** Uploads in the parts LinkedIn asks for, then waits until it has processed the video. */
async function uploadVideo(token: string, owner: string, url: string): Promise<string> {
  const {bytes} = await downloadMedia(url, NAME);
  const {value} = await json<{
    value: {video: string; uploadToken?: string; uploadInstructions: {uploadUrl: string; firstByte: number; lastByte: number}[]};
  }>('https://api.linkedin.com/rest/videos?action=initializeUpload', NAME, {
    method: 'POST',
    headers: restHeaders(token),
    body: JSON.stringify({
      initializeUploadRequest: {owner, fileSizeBytes: bytes.length, uploadCaptions: false, uploadThumbnail: false}
    })
  });

  const uploadedPartIds: string[] = [];
  for (const part of value.uploadInstructions) {
    const res = await http(part.uploadUrl, {
      method: 'PUT',
      headers: {'Content-Type': 'application/octet-stream'},
      body: bytes.subarray(part.firstByte, part.lastByte + 1),
      timeoutMs: 120_000
    });
    await assertOk(res, NAME);
    uploadedPartIds.push((res.headers.get('etag') ?? '').replace(/"/g, ''));
  }
  const done = await http('https://api.linkedin.com/rest/videos?action=finalizeUpload', {
    method: 'POST',
    headers: restHeaders(token),
    body: JSON.stringify({
      finalizeUploadRequest: {video: value.video, uploadToken: value.uploadToken ?? '', uploadedPartIds}
    })
  });
  await assertOk(done, NAME);

  for (let attempt = 0; attempt < 30; attempt += 1) {
    const state = await json<{status?: string; processingFailureReason?: string; duration?: number; aspectRatioWidth?: number; aspectRatioHeight?: number}>(
      `https://api.linkedin.com/rest/videos/${encodeURIComponent(value.video)}`,
      NAME,
      {headers: restHeaders(token)}
    );
    logger.info(
      {
        video: value.video,
        attempt,
        bytes: bytes.length,
        parts: uploadedPartIds.length,
        partsWithoutId: uploadedPartIds.filter(id => !id).length,
        status: state.status,
        reason: state.processingFailureReason,
        duration: state.duration,
        width: state.aspectRatioWidth,
        height: state.aspectRatioHeight
      },
      'LinkedIn video status'
    );
    if (state.status === 'AVAILABLE') return value.video;
    if (state.status === 'PROCESSING_FAILED') {
      throw new ProviderError(
        `LinkedIn could not process the video: ${state.processingFailureReason ?? 'unknown reason'}`,
        'MEDIA_REJECTED',
        false
      );
    }
    await sleep(4000);
  }
  throw new ProviderError('LinkedIn is still processing the video; will try again', 'MEDIA_PROCESSING', true);
}

/**
 * LinkedIn can accept a video post and then never show it. Records what it says
 * about the post; reading may be refused, and must never fail a published post.
 */
async function logPostState(token: string, urn: string, createStatus: number) {
  try {
    const res = await http(`https://api.linkedin.com/rest/posts/${encodeURIComponent(urn)}?viewContext=AUTHOR`, {
      headers: restHeaders(token),
      timeoutMs: 10_000
    });
    const body = (await res.json()) as {lifecycleState?: string; message?: string};
    logger.info(
      {urn, createStatus, readStatus: res.status, lifecycleState: body.lifecycleState, reason: body.message},
      'LinkedIn video post state'
    );
  } catch (err) {
    logger.warn({err, urn, createStatus}, 'Could not read the LinkedIn video post back');
  }
}

export const linkedinProvider: SocialProvider = {
  platform: 'linkedin',

  isConfigured: () => Boolean(env.LINKEDIN_CLIENT_ID && env.LINKEDIN_CLIENT_SECRET),

  authorizeUrl(state, redirectUri) {
    const params = new URLSearchParams({
      response_type: 'code',
      client_id: env.LINKEDIN_CLIENT_ID ?? '',
      redirect_uri: redirectUri,
      state,
      scope: scopes().join(' ')
    });
    return `https://www.linkedin.com/oauth/v2/authorization?${params}`;
  },

  async exchangeCode(code, redirectUri) {
    const tokenRes = await json<{
      access_token: string;
      expires_in: number;
      refresh_token?: string;
      scope?: string;
    }>('https://www.linkedin.com/oauth/v2/accessToken', NAME, {
      method: 'POST',
      headers: {'Content-Type': 'application/x-www-form-urlencoded'},
      body: form({
        grant_type: 'authorization_code',
        code,
        redirect_uri: redirectUri,
        client_id: env.LINKEDIN_CLIENT_ID,
        client_secret: env.LINKEDIN_CLIENT_SECRET
      })
    });
    const token: TokenSet = {
      accessToken: tokenRes.access_token,
      refreshToken: tokenRes.refresh_token ?? null,
      expiresAt: new Date(Date.now() + tokenRes.expires_in * 1000),
      scopes: (tokenRes.scope ?? '').split(/[ ,]+/).filter(Boolean)
    };

    const me = await json<{sub: string; name?: string; picture?: string}>(
      'https://api.linkedin.com/v2/userinfo',
      NAME,
      {headers: {Authorization: `Bearer ${token.accessToken}`}}
    );
    const accounts: ConnectedAccount[] = [
      {
        platformAccountId: `urn:li:person:${me.sub}`,
        accountType: 'profile',
        accountName: me.name ?? 'LinkedIn member',
        profileImageUrl: me.picture,
        token
      }
    ];

    // Company Pages the person administers. Only available after LinkedIn
    // approves the Community Management API; a refusal is not fatal.
    if (env.LINKEDIN_ORGANIZATIONS && token.scopes.includes('w_organization_social')) {
      try {
        const acls = await json<{elements?: {organization: string}[]}>(
          'https://api.linkedin.com/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED',
          NAME,
          {headers: restHeaders(token.accessToken)}
        );
        for (const acl of acls.elements ?? []) {
          const id = acl.organization.split(':').pop();
          const org = await json<{localizedName?: string; vanityName?: string}>(
            `https://api.linkedin.com/rest/organizations/${id}`,
            NAME,
            {headers: restHeaders(token.accessToken)}
          );
          accounts.push({
            platformAccountId: acl.organization,
            accountType: 'organization',
            accountName: org.localizedName ?? 'LinkedIn Page',
            accountUsername: org.vanityName,
            token
          });
        }
      } catch {
        // Keep the personal profile even if Pages could not be listed.
      }
    }
    return accounts;
  },

  async refresh(refreshToken) {
    const res = await json<{access_token: string; expires_in: number; refresh_token?: string}>(
      'https://www.linkedin.com/oauth/v2/accessToken',
      NAME,
      {
        method: 'POST',
        headers: {'Content-Type': 'application/x-www-form-urlencoded'},
        body: form({
          grant_type: 'refresh_token',
          refresh_token: refreshToken,
          client_id: env.LINKEDIN_CLIENT_ID,
          client_secret: env.LINKEDIN_CLIENT_SECRET
        })
      }
    );
    return {
      accessToken: res.access_token,
      refreshToken: res.refresh_token ?? refreshToken,
      expiresAt: new Date(Date.now() + res.expires_in * 1000),
      scopes: []
    };
  },

  async publish({account, content}: PublishInput) {
    const token = account.accessToken;
    const author = account.platformAccountId;
    const video = content.media.find(m => m.type === 'video');
    const images: string[] = [];
    for (const item of video ? [] : content.media.slice(0, 20)) {
      images.push(await uploadImage(token, author, item.storageUrl as string));
    }

    const body: Record<string, unknown> = {
      author,
      commentary: toLittleText(content.text),
      visibility: 'PUBLIC',
      distribution: {feedDistribution: 'MAIN_FEED', targetEntities: [], thirdPartyDistributionChannels: []},
      lifecycleState: 'PUBLISHED',
      isReshareDisabledByAuthor: false
    };
    if (video) {
      const id = await uploadVideo(token, author, video.storageUrl as string);
      body.content = {media: {id, title: content.title || 'Video'}};
    } else if (images.length === 1) {
      body.content = {media: {id: images[0], altText: content.altText ?? ''}};
    } else if (images.length > 1) {
      body.content = {multiImage: {images: images.map(id => ({id, altText: content.altText ?? ''}))}};
    }

    const res = await http('https://api.linkedin.com/rest/posts', {
      method: 'POST',
      createsPost: true,
      headers: restHeaders(token),
      body: JSON.stringify(body)
    });
    await assertOk(res, NAME);
    const urn = res.headers.get('x-restli-id') ?? res.headers.get('x-linkedin-id') ?? '';
    if (video) await logPostState(token, urn, res.status);
    return {
      externalPostId: urn,
      publishedUrl: urn ? `https://www.linkedin.com/feed/update/${urn}/` : undefined
    };
  }
};
