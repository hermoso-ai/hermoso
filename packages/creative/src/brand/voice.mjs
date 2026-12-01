
import { completeJson } from '../llm.mjs';
import { VOICE_GUIDE_SCHEMA, VOICE_GUIDE_SYSTEM } from './schema.mjs';

/** Below this much real copy there is not enough to characterise a voice: skip rather than guess. */
export const VOICE_GUIDE_MIN_CHARS = 1500;

/**
 * Extract a voice guide from real copy. Returns the guide, or null (thin copy, no text provider, or a failure:
 * a voice guide is an enrichment, never a reason for a draft to fail).
 * sample_lines are kept only when they really appear in the supplied text: a fabricated "quote" never survives.
 */
export async function buildVoiceGuide(ctx, profile, pages) {
  const text = String(pages || '').replace(/\s+/g, ' ').trim();
  if (text.length < VOICE_GUIDE_MIN_CHARS) return null;
  if (!ctx?.providers?.text?.complete) return null;
  try {
    const vg = await completeJson(ctx, {
      system: VOICE_GUIDE_SYSTEM,
      schema: VOICE_GUIDE_SCHEMA,
      prompt: `Brand: ${profile?.name || '(unknown)'}${profile?.category ? ' — ' + profile.category : ''}\n\nTheir REAL published copy (extract the voice from THIS text; sample_lines must be verbatim from it):\n"""\n${text.slice(0, 8000)}\n"""`,
    });
    const hay = text.toLowerCase();
    vg.sample_lines = Array.isArray(vg.sample_lines)
      ? vg.sample_lines.filter((l) => { const n = String(l || '').replace(/\s+/g, ' ').toLowerCase().trim(); return n.length >= 3 && hay.includes(n); }).slice(0, 3)
      : [];
    if (!vg.tone_dims || typeof vg.tone_dims !== 'object') vg.tone_dims = {};
    if (!Array.isArray(vg.words_they_love)) vg.words_they_love = [];
    if (!Array.isArray(vg.words_to_avoid)) vg.words_to_avoid = [];
    return vg;
  } catch { return null; }
}

/**
 * Compact serialisation for copy-authoring prompts (~190 tokens at most). A rich guide is trimmed least-critical-first
 * (2nd sample line → tail of the loved words → tail of the avoided words) so the directive stays lean. A person
 * speaking in a UGC or organic video only borrows the voice's word choice: the guide is the BRAND's copy voice.
 */
export function serializeVoiceGuide(vg) {
  if (!vg || typeof vg !== 'object') return '';
  const clip = (s, n) => { s = String(s || '').replace(/\s+/g, ' ').trim(); return s.length > n ? s.slice(0, n - 1).trimEnd() + '…' : s; };
  const d = vg.tone_dims || {};
  const dims = ['formality', 'energy', 'warmth', 'humor', 'directness', 'technicality'].map((k) => (d[k] ? `${k}: ${clip(d[k], 60)}` : '')).filter(Boolean).join('; ');
  const love = (Array.isArray(vg.words_they_love) ? vg.words_they_love : []).map((w) => clip(w, 40)).filter(Boolean).slice(0, 12);
  const avoid = (Array.isArray(vg.words_to_avoid) ? vg.words_to_avoid : []).map((w) => clip(w, 30)).filter(Boolean).slice(0, 10);
  const samples = (Array.isArray(vg.sample_lines) ? vg.sample_lines : []).slice(0, 2).map((s) => clip(s, 140)).filter(Boolean);
  const assemble = () => {
    const parts = [];
    if (dims) parts.push(`write the brand's own copy in this voice (a person talking in a UGC or organic video only borrows its word choice): ${dims}`);
    if (love.length) parts.push(`Words they use: ${love.join(', ')}`);
    if (avoid.length) parts.push(`Never use: ${avoid.join(', ')}`);
    if (samples.length) parts.push(`Sound like: ${samples.map((s) => `"${s}"`).join(' / ')}`);
    return parts.length ? 'VOICE GUIDE — ' + parts.join('. ') + '.' : '';
  };
  let out = assemble();
  const BUDGET = 760;
  while (out.length > BUDGET) {
    if (samples.length > 1) samples.pop();
    else if (love.length > 4) love.pop();
    else if (avoid.length > 4) avoid.pop();
    else if (love.length > 1) love.pop();
    else break;
    out = assemble();
  }
  return out;
}
