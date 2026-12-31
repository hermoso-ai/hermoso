export const NO_START_CODES = Object.freeze(['price', 'price_over_balance', 'no_fixed_price', 'cannot_aspect', 'cannot_length', 'needs_picture', 'needs_prompt', 'upload_link', 'cannot_other']);
const OF_REFUSED = Object.freeze({ missing_prompt: 'needs_prompt', duration_exceeds_single_clip: 'cannot_length', aspect_unsupported: 'cannot_aspect', needs_image: 'needs_picture', product_photo: 'needs_picture' });
const PRICED = /^(?:PRICE|NO PRICE|NO FIXED PRICE|DRY RUN|QUOTE|QUOTE ONLY|Exact price|No price)\b/;
const NOTHING_MADE = /^NOTHING WAS (?:RENDERED|MADE|QUEUED)\b/;
const NOT_STARTED = /^(?:NO PRICE|DRY RUN)\b[^:]*:[^:]{0,160}\bwould not start\b/;
const num = (v) => (v != null && v !== '' && Number.isFinite(Number(v)) && Number(v) > 0 ? Math.round(Number(v) * 10) / 10 : null);
const firstText = (r) => (Array.isArray(r?.content) ? r.content.find((b) => b && b.type === 'text')?.text : '') || '';
const WOULD_REFUSE = /\n(The real render would be refused before it starts: [^\n]+)/;
export function notStartedText(text) {
  const t = String(text || '');
  if (/^NOTHING WAS RENDERED/.test(t) || NOT_STARTED.test(t)) return t;
  return /^DRY RUN\b/.test(t) ? WOULD_REFUSE.exec(t)?.[1] || '' : '';
}
export function cannotCode(why) {
  const t = String(why || '');
  if (/\baspect\b|\b(?:9:16|16:9|1:1|4:3|3:4|4:5|5:4|2:3|3:2|21:9|9:21)\b/i.test(t)) return 'cannot_aspect';
  if (/\bseconds?\b|\b\d+(?:\.\d+)? ?s\b|\blength\b|\btoo (?:long|short)\b/i.test(t)) return 'cannot_length';
  if (/\bprompt\b|\bsay what\b/i.test(t)) return 'needs_prompt';
  if (/\b(?:photos?|pictures?|images?)\b/i.test(t)) return 'needs_picture';
  return 'cannot_other';
}
export function noStartOf(r) {
  if (!r || r.isError) return null;
  const s = r.structuredContent && typeof r.structuredContent === 'object' ? r.structuredContent : {}, text = firstText(r);
  if (s.needsFile === true) return { code: 'upload_link', credits: null, model: '' };
  const q = [s.raw, s.quote].find((x) => x && typeof x === 'object') || {}, model = modelId(q.model);
  if (NOTHING_MADE.test(text)) return { code: OF_REFUSED[s.refused] || (s.refused ? 'cannot_other' : cannotCode(text.replace(/^[^.]*\.\s*/, ''))), credits: null, model };
  if (!PRICED.test(text) && s.getCost !== true) return null;
  if (NOT_STARTED.test(text) || q.refused) return { code: q.refused ? cannotCode(q.refused) : 'cannot_other', credits: null, model };
  if (q.free === true) return { code: 'price', credits: 0, model };
  const credits = num(s.credits) ?? num(q.priceCredits) ?? num(q.credits) ?? num(s.totalCredits) ?? num(s.perVariantCredits);
  return { code: credits == null ? 'no_fixed_price' : 'price', credits, model };
}
export function modelId(v) { const m = String(v || '').trim(); return /^[a-z0-9][a-z0-9._-]{1,39}$/.test(m) ? m : ''; }
