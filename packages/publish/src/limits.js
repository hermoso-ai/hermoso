
const encoder = new TextEncoder();

export function graphemeCount(text) {
  const s = String(text ?? '');
  if (typeof Intl !== 'undefined' && Intl.Segmenter) {
    let n = 0;
    for (const _ of new Intl.Segmenter(undefined, { granularity: 'grapheme' }).segment(s)) n++;
    return n;
  }
  return [...s].length;
}

export function textLength(text, unit = 'chars') {
  const s = String(text ?? '');
  if (unit === 'bytes') return encoder.encode(s).length;
  if (unit === 'graphemes') return graphemeCount(s);
  return [...s].length;
}

const UNIT_WORD = { chars: 'characters', graphemes: 'characters', bytes: 'bytes' };

const cap = (max, unit, whose, what, platform, src, hint) => Object.freeze({ max, unit, whose, what, platform, src, ...(hint ? { hint } : {}) });

export const TEXT_CAPS = Object.freeze({
  'facebook.post': cap(63206, 'chars', 'vendor', 'a Facebook post', 'Facebook', 'Facebook published post length'),
  'instagram.caption': cap(2200, 'chars', 'vendor', 'an Instagram caption', 'Instagram', 'Instagram published caption limit'),
  'threads.post': cap(500, 'chars', 'vendor', 'a Threads post', 'Threads', 'Threads published 500-character limit',
    'For longer text keep a short lead (500 or fewer) in the post and pass the full text as longText; Threads shows it as a text attachment of up to 10,000 characters.'),
  'threads.longText': cap(10000, 'chars', 'vendor', 'a Threads text attachment', 'Threads', 'Threads text attachment limit'),
  'threads.reply': cap(500, 'chars', 'vendor', 'a Threads reply', 'Threads', 'a reply is an ordinary Threads post'),
  'x.post': cap(25000, 'chars', 'vendor', 'an X post', 'X', 'X long-post limit; over 280 characters needs X Premium on the posting account, and X answers for that itself'),
  'linkedin.commentary': cap(3000, 'chars', 'ours', 'a LinkedIn post', 'LinkedIn', 'LinkedIn product post length; the API refuses over-length commentary with FIELD_LENGTH_TOO_LONG but publishes no number'),
  'linkedin.comment': cap(1250, 'chars', 'ours', 'a LinkedIn comment', 'LinkedIn', 'LinkedIn product comment length; not stated on the API reference'),
  'tiktok.caption': cap(2200, 'chars', 'vendor', 'a TikTok video caption', 'TikTok', 'TikTok Content Posting API post_info.title'),
  'tiktok.photoTitle': cap(90, 'chars', 'vendor', 'a TikTok photo post title', 'TikTok', 'TikTok Content Posting API photo post_info.title'),
  'tiktok.photoDescription': cap(4000, 'chars', 'vendor', 'a TikTok photo post caption', 'TikTok', 'TikTok Content Posting API photo post_info.description'),
  'youtube.title': cap(100, 'chars', 'vendor', 'a YouTube video title', 'YouTube', 'YouTube Data API videos snippet.title'),
  'youtube.description': cap(5000, 'chars', 'vendor', 'a YouTube video description', 'YouTube', 'YouTube Data API videos snippet.description; counted in characters, not bytes'),
  'youtube.comment': cap(10000, 'chars', 'vendor', 'a YouTube comment reply', 'YouTube', 'YouTube Data API comments snippet.textOriginal'),
  'pinterest.title': cap(100, 'chars', 'vendor', 'a Pin title', 'Pinterest', 'Pinterest v5 pins title'),
  'pinterest.description': cap(800, 'chars', 'vendor', 'a Pin description', 'Pinterest', 'Pinterest v5 pins description'),
  'bluesky.post': cap(300, 'graphemes', 'vendor', 'a Bluesky post', 'Bluesky', 'app.bsky.feed.post text maxGraphemes 300'),
  'reddit.title': cap(300, 'chars', 'vendor', 'a Reddit post title', 'Reddit', 'Reddit submit title limit'),
  'reddit.body': cap(40000, 'chars', 'vendor', 'a Reddit post body', 'Reddit', 'Reddit self-post body limit'),
  'reddit.comment': cap(10000, 'chars', 'vendor', 'a Reddit comment', 'Reddit', 'Reddit comment limit'),
  'google_business.post': cap(1500, 'chars', 'vendor', 'a Business Profile post', 'Google Business Profile', 'localPosts summary limit'),
  'google_business.reviewReply': cap(4096, 'bytes', 'vendor', 'a review reply', 'Google Business Profile', 'reviews.updateReply comment limit'),
  'telegram.text': cap(4096, 'chars', 'vendor', 'a Telegram message', 'Telegram', 'Bot API sendMessage text 1-4096 characters'),
  'telegram.caption': cap(1024, 'chars', 'vendor', 'a caption on a Telegram photo or video', 'Telegram', 'Bot API sendPhoto/sendVideo caption 0-1024 characters'),
  'discord.content': cap(2000, 'chars', 'vendor', 'a Discord message', 'Discord', 'Execute Webhook content'),
  'slack.text': cap(40000, 'chars', 'vendor', 'a Slack message', 'Slack', 'chat.postMessage / incoming webhook text'),
  'wordpress.body': cap(1_000_000, 'chars', 'ours', 'a blog post body', 'WordPress', 'WordPress states no limit; this ceiling is ours'),
  'meta.commentReply': cap(2000, 'chars', 'ours', 'a comment reply', 'Meta', 'not located in Meta reference; this ceiling is ours'),
  'post.firstComment': cap(2000, 'chars', 'ours', 'a first comment', 'the platform', 'no platform cap located; this ceiling is ours'),
  'instagram.dm': cap(1000, 'chars', 'vendor', 'an Instagram message', 'Instagram', 'Instagram messaging text limit'),
  'messenger.text': cap(2000, 'chars', 'vendor', 'a Messenger message', 'Messenger', 'Messenger Send API text limit'),
  'x.dm': cap(10000, 'chars', 'vendor', 'an X direct message', 'X', 'X DM text limit'),
  'whatsapp.text': cap(4096, 'chars', 'vendor', 'a WhatsApp message', 'WhatsApp', 'Cloud API text body limit'),
  'line.text': cap(5000, 'chars', 'vendor', 'a LINE message', 'LINE', 'Messaging API text message limit'),
});

/** The refusal sentence for an over-length field, or null when it fits. Pure. */
export function textRefusal(key, text, { where = '', nothing = 'published' } = {}) {
  const c = TEXT_CAPS[key];
  if (!c) throw new Error(`textRefusal: no cap registered for "${key}"`);
  const n = textLength(text, c.unit);
  if (n <= c.max) return null;
  const over = n - c.max;
  const word = (count) => {
    const w = UNIT_WORD[c.unit] || c.unit;
    return count === 1 ? w.replace(/s$/, '') : w;
  };
  const owner = c.whose === 'vendor' ? `${c.platform} allows` : 'this publisher allows up to';
  const chars = textLength(text, 'chars');
  const gloss = c.unit === 'bytes' && chars !== n
    ? ` It is ${chars} characters, but ${c.platform} counts bytes here and emoji or non-Latin characters take several bytes each.`
    : '';
  return `${where || c.what} is ${n} ${word(n)}; ${owner} ${c.max}. Shorten it by ${over} ${word(over)}.${gloss}${c.hint ? ` ${c.hint}` : ''} Nothing was ${nothing}.`;
}

export function textCap(key) {
  const c = TEXT_CAPS[key];
  if (!c) throw new Error(`textCap: no cap registered for "${key}"`);
  return c.max;
}

/** Throw a user-input error (nothing published) if `text` is over the cap for `key`. */
export function assertText(key, text, opts) {
  const r = textRefusal(key, text, opts);
  if (r) {
    const e = new Error(r);
    e.status = 400;
    e.userInput = true;
    e.publishedNothing = true;
    e.code = 'TEXT_TOO_LONG';
    throw e;
  }
}
