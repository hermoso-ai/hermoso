import facebook from './facebook.js';
import instagram from './instagram.js';
import threads from './threads.js';
import x from './x.js';
import linkedin from './linkedin.js';
import tiktok from './tiktok.js';
import youtube from './youtube.js';
import pinterest from './pinterest.js';
import bluesky from './bluesky.js';
import reddit from './reddit.js';
import googleBusiness from './google-business.js';
import telegram from './telegram.js';
import wordpress from './wordpress.js';
import { discord, slack } from './webhooks.js';
import messenger from './messenger.js';
import whatsapp from './whatsapp.js';
import line from './line.js';
import { userError } from '../errors.js';
import { TEXT_CAPS } from '../limits.js';

export const CHANNELS = Object.freeze({
  facebook, instagram, threads, x, linkedin, tiktok, youtube, pinterest, bluesky, reddit,
  google_business: googleBusiness, telegram, wordpress, discord, slack,
  messenger, whatsapp, line,
});

export const ALIASES = Object.freeze({
  twitter: 'x', tweet: 'x', fb: 'facebook', ig: 'instagram', insta: 'instagram', yt: 'youtube', tt: 'tiktok',
  gbp: 'google_business', gmb: 'google_business', google_my_business: 'google_business', li: 'linkedin',
  bsky: 'bluesky', tg: 'telegram', wp: 'wordpress', blog: 'wordpress', wa: 'whatsapp',
});

export const normalizeChannel = (c) => {
  const s = String(c || '').trim().toLowerCase();
  return ALIASES[s] || s;
};

export function getChannel(id) {
  if (id == null || String(id).trim() === '') throw userError(`Say which channel: channel is required (one of ${Object.keys(CHANNELS).join(', ')}).`, { code: 'CHANNEL_REQUIRED' });
  const k = normalizeChannel(id);
  const ch = CHANNELS[k];
  if (!ch) throw userError(`Unknown channel "${id}". Channels: ${Object.keys(CHANNELS).join(', ')}.`);
  return ch;
}

export const PUBLISH_CHANNELS = Object.freeze(Object.keys(CHANNELS).filter((k) => typeof CHANNELS[k].publish === 'function'));
export const INBOX_CHANNELS = Object.freeze(Object.keys(CHANNELS).filter((k) => CHANNELS[k].inbox));

/** What each channel can do, derived from the code rather than a hand-kept list. */
export function capabilities() {
  return Object.entries(CHANNELS).map(([id, c]) => ({
    id,
    label: c.label,
    credentialProvider: c.provider,
    publish: typeof c.publish === 'function',
    visibility: c.visibility ? Object.keys(c.visibility) : [],
    textLimit: c.textCap ? { max: TEXT_CAPS[c.textCap].max, unit: TEXT_CAPS[c.textCap].unit } : null,
    requiresMedia: !!c.requiresMedia,
    deletePost: typeof c.deletePost === 'function',
    metrics: typeof c.metrics === 'function',
    inbox: c.inbox ? c.inbox.kinds : [],
    directMessages: typeof c.sendDm === 'function',
    privateReplies: typeof c.privateReply === 'function',
    webhookIngest: typeof c.ingest === 'function',
  }));
}
