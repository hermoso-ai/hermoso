const full = (x) => (Array.isArray(x) ? x.length > 0 : !!x);
export function cardHasWork(sc) {
  if (!sc || typeof sc !== 'object') return false;
  if (sc.jobId || sc.stillRendering || (sc.id && sc.status) || full(sc.jobs) || full(sc.jobIds)) return true;
  if (!sc.app && Array.isArray(sc.options) && sc.options.some((o) => o?.say)) return true;
  for (const o of [sc, sc.raw, sc.result, sc.result?.data]) if (o && typeof o === 'object' && ['url', 'image', 'video', 'audio', 'images', 'thumbnails', 'items'].some((k) => full(o[k]))) return true;
  return false;
}
const CREDIT_RE = /more credits|out of credits|not enough credits|needs? \d+ credits|credit limit/i;
const PRICE_RE = /^(PRICE|NO PRICE|NO FIXED PRICE|DRY RUN|VOICE QUOTE|DIALOGUE QUOTE|Exact price|No price)\b/;
const an = (n) => (/^(8|11|18|8\d)(\.|$)/.test(String(n)) ? 'An' : 'A');
const VOICE_TOOL = /voice/;
const VIDEO_TOOL = /video|film|avatar|twin|template|explainer|subtitle|clip|hook|multiply|post_edit|reel|dub/;
const IMAGE_TOOL = /image|thumbnail|static|headline|resize/;
function thing(tool, args) {
  const s = Number(args?.durationSeconds), video = VIDEO_TOOL.test(tool);
  if (video && s > 0 && s < 600) return `${an(s)} ${s}-second video`;
  return video ? 'This video' : IMAGE_TOOL.test(tool) ? 'This image' : VOICE_TOOL.test(tool) ? 'This voice clip' : 'This';
}
export function cardNote(tool, args, r) {
  const sc = r?.structuredContent;
  if (cardHasWork(sc)) return null;
  const text = String((r?.content || []).find((c) => c && c.type === 'text')?.text || '');
  if (r?.isError) return CREDIT_RE.test(text) ? { credits: true } : { title: 'This didn\'t go through', text: 'The message below says why.' };
  if (sc?.planShown === true && Array.isArray(sc.plan)) return { title: sc.plan.length === 1 ? 'Your plan: 1 post' : `Your week: ${sc.plan.length} posts`, text: 'The plan is in the message below. Nothing was made yet.' };
  if (sc?.needsConfirm === true && Number(sc.quote?.credits) > 0) return { title: `${Number(sc.quote.posts) > 1 ? `${sc.quote.posts} posts cost` : 'This costs'} about ${Math.round(Number(sc.quote.credits))} credits`, text: 'Nothing was made.' };
  if (PRICE_RE.test(text) || sc?.getCost === true || sc?.dryRun === true || sc?.quoteOnly === true) {
    const q = sc?.quote || sc?.raw || sc || {};
    const n = Number(q.priceCredits) > 0 ? Number(q.priceCredits) : Number(q.credits) > 0 ? Number(q.credits) : Number(sc?.totalCredits) > 0 ? Number(sc.totalCredits) : 0;
    if (q.refused || /^NO PRICE|would not start/.test(text)) return { title: 'This can\'t be made as asked', text: 'The message below says why. Nothing was made.' };
    if (q.free) return { title: `${thing(tool, args)} uses no credits`, text: 'Nothing was made.' };
    if (!(n > 0)) return { title: 'This one has no fixed price', text: 'Nothing was made.' };
    return { title: `${thing(tool, args)} costs about ${Math.round(n * 10) / 10} credit${n === 1 ? '' : 's'}`, text: 'Nothing was made.' };
  }
  return { title: 'Nothing has been made yet', text: 'The message below says what is next.' };
}
export function withCardNote(tool, args, r) {
  if (!r || typeof r !== 'object' || !Array.isArray(r.content)) return r;
  let note = null; try { note = cardNote(String(tool || ''), args, r); } catch { return r; }
  if (note) return { ...r, structuredContent: { ...(r.structuredContent || {}), cardNote: note, cardTool: String(tool || '') } };
  const s0 = r.structuredContent, s = s0 && (s0.stillRendering === true || s0.status === 'queued' || s0.status === 'running') ? { ...s0, saidAt: Date.now() } : s0; if (s !== s0) r = { ...r, structuredContent: s };
  return s && !['jobId', 'url', 'image', 'video', 'jobs'].some((k) => full(s[k])) ? { ...r, structuredContent: { ...s, cardTool: String(tool || '') } } : r;
}
