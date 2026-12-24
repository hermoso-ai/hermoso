
const YOUTUBE_DOMAINS = ['youtube.com', 'youtu.be', 'youtube-nocookie.com'];

export function isYouTubeUrl(raw) {
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!/^https?:\/\//i.test(s)) return false;
  let h = '';
  try { h = new URL(s).hostname.toLowerCase().replace(/\.$/, ''); } catch { return false; }
  return YOUTUBE_DOMAINS.some((d) => h === d || h.endsWith('.' + d));
}

export const YOUTUBE_FILE_JOBS = new Set(['clipper', 'lineswap', 'subtitles', 'reframe', 'upscale', 'videoedit', 'dub', 'voiceswap', 'multiply', 'motion', 'motionmoving', 'postedit', 'videofinish', 'fixbeat', 'repurpose', 'explainer', 'insertscene']);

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

export function youtubeFileJobInput(type, input) {
  return YOUTUBE_FILE_JOBS.has(String(type || '')) && !!youtubeSourceIn(input);
}

export const YOUTUBE_FILE_TOOLS = new Set([
  'clip_video', 'add_subtitles', 'repurpose_video', 'add_presenter', 'video_frames', 'check_video', 'make_insert', 'insert_scene',
  'face_swap_video', 'track_objects', 'hide_faces', 'split_vocals', 'video_filter', 'cut_out_video_background',
  'change_video_text', 'multiply_ad', 'hook_variants', 'edit_video', 'post_edit', 'reangle_video', 'recast_motion',
  'recast_hook', 'finish_video', 'fix_beat', 'make_motion_film',
]);

export const YOUTUBE_NO_DOWNLOAD_TEXT = 'YouTube does not let us download videos, so nothing was made and nothing was charged. If the video is yours, upload the original file here and we will work from that.';

export const youtubeRefusalText = () => YOUTUBE_NO_DOWNLOAD_TEXT;

export function studioYoutubeRefusal(name, input) {
  if (!YOUTUBE_FILE_TOOLS.has(String(name || '')) || !youtubeSourceIn(input)) return '';
  return `NOT STARTED. ${youtubeRefusalText()} Tell the user exactly that in their own language, never say it has started, and do not call this tool again with the YouTube link.`;
}
