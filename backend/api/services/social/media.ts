import {env} from '../../config/env';
import {SchedulablePlatform} from '../../constants/social';
import {PostMedia} from '../../models/SocialPost.model';

/**
 * The exact file each platform is given. Platforms refuse or garble formats
 * they do not support, so those are converted by Cloudinary through the URL;
 * a file the platform takes as it is goes out untouched.
 */

/** Cloudinary converts a video on request only up to this size (free plan). */
const MAX_CONVERT_BYTES = 40 * 1024 * 1024;
/** Above this, Facebook can refuse a photo, so it is sent as a lighter JPEG. */
const MAX_ORIGINAL_IMAGE_BYTES = 4 * 1024 * 1024;

const IMAGE_FORMATS: Partial<Record<SchedulablePlatform, string[]>> = {
  facebook: ['jpg', 'jpeg', 'png', 'gif'],
  linkedin: ['jpg', 'jpeg', 'png', 'gif']
};
const VIDEO_FORMATS: Partial<Record<SchedulablePlatform, string[]>> = {
  facebook: ['mp4', 'mov'],
  instagram: ['mp4', 'mov'],
  tiktok: ['mp4', 'mov', 'webm'],
  linkedin: ['mp4']
};

/** Instagram refuses images outside 4:5 to 1.91:1, so those get white bars instead of a crop. */
const INSTAGRAM_FIT =
  'if_ar_lt_4:5/ar_4:5,b_white,c_pad/if_end/if_ar_gt_191:100/ar_191:100,b_white,c_pad/if_end/b_white,c_limit,h_1800,q_90,w_1440';

const CLOUDINARY_URL = /^(https:\/\/res\.cloudinary\.com\/[^/]+\/(?:image|video)\/upload\/)([^?]+)/;

function deliver(url: string, transformation: string, extension: string): string {
  const match = CLOUDINARY_URL.exec(url);
  if (!match) return url;
  return `${match[1]}${transformation}/${match[2].replace(/\.[a-z0-9]+$/i, '')}.${extension}`;
}

const extensionOf = (url: string) => /\.([a-z0-9]+)(?:\?.*)?$/i.exec(url)?.[1].toLowerCase() ?? '';

function needsVideoConversion(platform: SchedulablePlatform, media: PostMedia): boolean {
  const formats = VIDEO_FORMATS[platform];
  return Boolean(formats) && !formats!.includes(extensionOf(media.storageUrl ?? ''));
}

/** Set when a video would have to be converted but is too big for that. */
export function videoFormatProblem(platform: SchedulablePlatform, media: PostMedia): string | null {
  return needsVideoConversion(platform, media) && media.size > MAX_CONVERT_BYTES
    ? `"${media.name}" has to be an MP4 video (other formats only work up to 40 MB)`
    : null;
}

function urlFor(platform: SchedulablePlatform, media: PostMedia): string | undefined {
  const url = media.storageUrl;
  if (!url) return url;
  if (media.type === 'video') {
    return needsVideoConversion(platform, media) ? deliver(url, 'ac_aac,vc_h264', 'mp4') : url;
  }
  if (platform === 'instagram') return deliver(url, INSTAGRAM_FIT, 'jpg');
  if (platform === 'tiktok') return deliver(url, 'b_white,c_limit,h_1920,q_90,w_1080', 'jpg');
  if (IMAGE_FORMATS[platform]?.includes(extensionOf(url)) && media.size <= MAX_ORIGINAL_IMAGE_BYTES) return url;
  return deliver(url, 'b_white,c_limit,h_4096,q_90,w_4096', 'jpg');
}

export function mediaForPlatform(platform: SchedulablePlatform, media: PostMedia[]): PostMedia[] {
  return media.map(item => ({...item, storageUrl: urlFor(platform, item)}));
}

/**
 * TikTok only fetches photos from a domain verified with it, so they are
 * served through the app's own address (rewrite in `frontend/next.config.ts`).
 */
export function onOwnDomain(url: string): string {
  return url.replace(/^https:\/\/res\.cloudinary\.com\/[^/]+\//, `${env.FRONTEND_URL.replace(/\/+$/, '')}/social-media/`);
}

/**
 * Asks for each file as the platform will, so a missing or unreadable one is
 * reported before the post goes out. Only a definite refusal counts: a slow or
 * busy answer does not block the post.
 */
export async function mediaProblems(platform: SchedulablePlatform, media: PostMedia[]): Promise<string[]> {
  const checks = mediaForPlatform(platform, media).map(async item => {
    if (!item.storageUrl || !CLOUDINARY_URL.test(item.storageUrl)) return null;
    try {
      const res = await fetch(item.storageUrl, {method: 'HEAD', signal: AbortSignal.timeout(8000)});
      return res.status === 400 || res.status === 404
        ? `"${item.name || 'A file'}" is missing or damaged. Remove it and upload it again`
        : null;
    } catch {
      return null;
    }
  });
  return (await Promise.all(checks)).filter((problem): problem is string => problem !== null);
}
