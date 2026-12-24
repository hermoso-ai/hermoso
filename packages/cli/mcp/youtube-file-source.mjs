
const YOUTUBE_DOMAINS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];

export function isYouTubeUrl(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https?:\/\//i.test(s)) return false;
  let h = '';
  try { h = new URL(s).hostname.toLowerCase().replace(/\.$/, ''); } catch { return false; }
  return YOUTUBE_DOMAINS.some((d) => h === d || h.endsWith('.' + d));
}

export const YOUTUBE_FILE_JOBS = new Set(['clipper', 'lineswap', 'subtitles', 'reframe', 'upscale', 'videoedit', 'dub', 'voiceswap', 'multiply', 'motion', 'motionmoving', 'postedit', 'videofinish', 'fixbeat', 'repurpose', 'explainer']);
export const YOUTUBE_TRANSCRIPT_HELPS_JOBS = new Set(['clipper', 'subtitles', 'dub', 'lineswap', 'voiceswap']);

const SOURCE_KEYS = ['video', 'url', 'videoUrl', 'src', 'source', 'hook', 'fromVideo', 'sourceVideo', 'audio'];
const LIST_KEYS = ['clips', 'videos', 'ops', 'segments', 'sources', 'inserts'];
const ITEM_KEYS = ['src', 'source', 'video', 'videoUrl', 'fromVideo', 'sourceVideo'];

export function youtubeSourceIn(input) {
  if (!input || typeof input !== 'object') return '';
  for (const k of SOURCE_KEYS) if (isYouTubeUrl(input[k])) return input[k].trim();
  for (const k of LIST_KEYS) {
    const list = input[k];
    if (!Array.isArray(list)) continue;
    for (const it of list.slice(0, 200)) {
      if (isYouTubeUrl(it)) return it.trim();
      if (it && typeof it === 'object') for (const j of ITEM_KEYS) if (isYouTubeUrl(it[j])) return it[j].trim();
    }
  }
  return '';
}

export function youtubeFileJobInput(type, input, { downloadable = false } = {}) {
  return !downloadable && YOUTUBE_FILE_JOBS.has(String(type || '')) && !!youtubeSourceIn(input);
}

export const YOUTUBE_FILE_TOOLS = new Map([
  ['clip_video', { transcript: true }], ['add_subtitles', { transcript: true }],
  ['repurpose_video', {}], ['add_presenter', {}], ['video_frames', {}], ['check_video', {}], ['make_insert', {}],
  ['face_swap_video', {}], ['track_objects', {}], ['hide_faces', {}], ['split_vocals', {}], ['video_filter', {}],
  ['cut_out_video_background', {}], ['change_video_text', { transcript: true }], ['multiply_ad', {}], ['hook_variants', {}],
  ['edit_video', {}], ['post_edit', {}], ['reangle_video', {}], ['recast_motion', {}], ['recast_hook', {}],
  ['finish_video', {}], ['fix_beat', {}], ['make_motion_film', {}],
]);

export const YOUTUBE_NO_DOWNLOAD_TEXT = 'YouTube does not let us download videos, so nothing was made and nothing was charged. Download the video yourself and upload the file here, and we will work from that.';

export function youtubeRefusalText({ transcript = false, forAgent = false } = {}) {
  if (!transcript) return YOUTUBE_NO_DOWNLOAD_TEXT;
  return forAgent
    ? `${YOUTUBE_NO_DOWNLOAD_TEXT} From the link alone, analyze_video can read what is said in the video from its YouTube captions (the spoken words with timestamps, not the picture): offer that, for example to choose the moments or check the words, and run it only if they want it.`
    : `${YOUTUBE_NO_DOWNLOAD_TEXT} From the link alone we can still read what is said in the video, from its captions (the words, not the picture): ask for that if it helps.`;
}

export function studioYoutubeRefusal(name, input, { downloadable = false } = {}) {
  const t = YOUTUBE_FILE_TOOLS.get(String(name || ''));
  if (downloadable || !t || !youtubeSourceIn(input)) return '';
  return `NOT STARTED. ${youtubeRefusalText({ transcript: !!t.transcript, forAgent: true })} Tell the user exactly that in their own language, never say it has started, and do not call this tool again with the YouTube link.`;
}
