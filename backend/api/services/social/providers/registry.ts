import {env} from '../../../config/env';
import {PlatformMode, SchedulablePlatform, SchedulablePlatforms, PLATFORM_LABELS} from '../../../constants/social';
import {PostMedia} from '../../../models/SocialPost.model';
import {facebookProvider, instagramProvider} from './meta';
import {linkedinProvider} from './linkedin';
import {tiktokProvider} from './tiktok';
import {youtubeProvider} from './youtube';
import {SocialProvider} from './types';
import {instagramLoginConfigured} from './instagramLogin';
import {instagramUnifiedConfigured} from './instagramUnified';
import {videoFormatProblem} from '../media';

const providers: Record<SchedulablePlatform, SocialProvider> = {
  instagram: instagramProvider,
  facebook: facebookProvider,
  tiktok: tiktokProvider,
  youtube: youtubeProvider,
  linkedin: linkedinProvider
};

export function getProvider(platform: SchedulablePlatform): SocialProvider {
  return providers[platform];
}

const MODE_ENV: Record<SchedulablePlatform, keyof typeof env> = {
  instagram: 'INSTAGRAM_MODE',
  facebook: 'FACEBOOK_MODE',
  tiktok: 'TIKTOK_MODE',
  youtube: 'YOUTUBE_MODE',
  linkedin: 'LINKEDIN_MODE'
};

/** `<PLATFORM>_MODE`. Without one, production posts for real and other environments only simulate. */
export function platformMode(platform: SchedulablePlatform): PlatformMode {
  return (env[MODE_ENV[platform]] as PlatformMode | undefined) ?? (env.NODE_ENV === 'production' ? 'live' : 'dryrun');
}

/** What the frontend needs to render the Connect buttons. */
export function platformSummaries() {
  return SchedulablePlatforms.map(platform => ({
    platform,
    label: PLATFORM_LABELS[platform],
    mode: platformMode(platform),
    configured: providers[platform].isConfigured(),
    // Instagram can also connect directly, for accounts not linked to Facebook.
    ...(platform === 'instagram'
      ? {instagramLoginConfigured: instagramLoginConfigured() || instagramUnifiedConfigured()}
      : {})
  }));
}

const CAPTION_LIMITS: Record<SchedulablePlatform, number> = {
  instagram: 2200,
  facebook: 63206,
  tiktok: 2200,
  youtube: 5000,
  linkedin: 3000
};

const VIDEO_LIMITS: Record<SchedulablePlatform, {minSeconds: number; maxSeconds: number; minVideoKb?: number; maxVideoMb: number}> = {
  instagram: {minSeconds: 3, maxSeconds: 15 * 60, maxVideoMb: 300},
  facebook: {minSeconds: 1, maxSeconds: 20 * 60, maxVideoMb: 1024},
  tiktok: {minSeconds: 3, maxSeconds: 10 * 60, maxVideoMb: 4096},
  youtube: {minSeconds: 1, maxSeconds: 15 * 60, maxVideoMb: 4096},
  linkedin: {minSeconds: 3, maxSeconds: 30 * 60, minVideoKb: 75, maxVideoMb: 500}
};

/**
 * Each platform's content rules, checked when a post is scheduled and again
 * before it is published. They apply in dry-run mode too, so a simulated
 * success means the real post would have been accepted on content grounds.
 */
export function validateContent(
  platform: SchedulablePlatform,
  content: {text: string; hashtags: string[]; media: PostMedia[]}
): string[] {
  const errors: string[] = [];
  const label = PLATFORM_LABELS[platform];
  const images = content.media.filter(m => m.type === 'image');
  const videos = content.media.filter(m => m.type === 'video');

  if (content.text.length > CAPTION_LIMITS[platform]) {
    errors.push(`${label} captions can be at most ${CAPTION_LIMITS[platform]} characters`);
  }
  if (content.media.some(m => !m.storageUrl || !/^https?:\/\//.test(m.storageUrl))) {
    errors.push('Every media file has to finish uploading before the post can be scheduled');
  }

  if (content.media.some(m => m.type === 'audio')) errors.push(`${label} does not accept audio files`);
  const {minSeconds, maxSeconds, minVideoKb = 0, maxVideoMb} = VIDEO_LIMITS[platform];
  for (const video of videos) {
    const problem = videoFormatProblem(platform, video);
    if (problem) errors.push(`${label}: ${problem}`);
    if (video.duration && video.duration < minSeconds) errors.push(`${label} videos must be at least ${minSeconds} seconds long`);
    if (video.duration && video.duration > maxSeconds) {
      errors.push(`${label} videos can be at most ${Math.floor(maxSeconds / 60)} minutes long`);
    }
    if (video.size < minVideoKb * 1024) errors.push(`${label} videos must be at least ${minVideoKb} KB`);
    if (video.size > maxVideoMb * 1024 * 1024) errors.push(`${label} videos can be at most ${maxVideoMb} MB`);
  }

  switch (platform) {
    case 'instagram':
      if (content.media.length === 0) errors.push('Instagram posts need an image or a video');
      if (content.media.length > 10) errors.push('Instagram allows at most 10 media items per post');
      if (content.hashtags.length > 30) errors.push('Instagram allows at most 30 hashtags');
      break;
    case 'facebook':
      if (!content.text.trim() && content.media.length === 0) errors.push('Facebook posts need text or media');
      if (videos.length > 1 || (videos.length === 1 && images.length > 0)) {
        errors.push('Facebook posts can have one video, or images, not both');
      }
      break;
    case 'tiktok':
      if (!(videos.length === 1 && images.length === 0) && !(videos.length === 0 && images.length > 0)) {
        errors.push('TikTok posts need one video or some photos, not both');
      }
      break;
    case 'youtube':
      if (videos.length !== 1) errors.push('YouTube posts need exactly one video');
      break;
    case 'linkedin':
      if (!content.text.trim() && content.media.length === 0) errors.push('LinkedIn posts need text or media');
      if (videos.length > 1 || (videos.length === 1 && images.length > 0)) {
        errors.push('LinkedIn posts can have one video, or images, not both');
      }
      if (images.length > 20) errors.push('LinkedIn allows at most 20 images per post');
      break;
  }
  return errors;
}
