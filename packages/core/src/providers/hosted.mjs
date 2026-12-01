import crypto from 'node:crypto';
import { hostedClient } from '../hosted.mjs';
import { HermosoError } from '../errors.mjs';
import { media, checkAgainst, flatten, parseJson, loadRef, contentBlocks } from './util.mjs';

const ASPECTS = ['1:1', '4:5', '9:16', '16:9', '3:4', '4:3', '2:3', '3:2'];

export function createHostedProvider({ client, apiKey, baseUrl, workspace, fetch } = {}) {
  const h = client || hostedClient({ apiKey, baseUrl, workspace, fetch });
  const capabilities = {
    image: { models: [], anyModel: true, aspects: ASPECTS, refsMax: 3 },
    video: { models: [], anyModel: true, aspects: ['9:16', '16:9', '1:1'], durations: [], refsMax: 1, audio: true, videoEdit: true },
    voice: { models: [], anyModel: true, voices: [] },
    text: { models: [], anyModel: true, schema: true, tools: false, images: true },
  };

  const isHosted = (u) => { try { const x = new URL(u); return x.origin === new URL(h.baseUrl).origin || /(^|\.)hermoso\.ai$/.test(x.hostname); } catch { return false; } };
  /** The `/v1` render endpoints take Hermoso-hosted images only, so anything else is uploaded first. */
  async function hostRef(ref) {
    if (typeof ref === 'string' && /^https?:\/\//.test(ref)) {
      if (isHosted(ref)) return ref;
      const m = await h.uploadMedia({ url: ref });
      return m?.url;
    }
    const { data, mimeType } = await loadRef(ref);
    const m = await h.uploadMedia({ data, contentType: mimeType });
    return m?.url;
  }

  /** A source video as a URL the `/v1/edits` endpoint takes: a public https link passes, bytes are uploaded. */
  async function hostVideo(v) {
    if (typeof v === 'string' && /^https:\/\//.test(v)) return v;
    if (typeof v === 'object' && typeof v?.url === 'string' && /^https:\/\//.test(v.url)) return v.url;
    const { data, mimeType } = await loadRef(v);
    const m = await h.uploadMedia({ data, contentType: mimeType || 'video/mp4' });
    return m?.url;
  }

  /** Images inside text messages are uploaded and named by URL in the prompt (and listed in `images`). */
  async function hostMessages(messages) {
    const images = [];
    const out = [];
    for (const m of messages) {
      if (typeof m.content === 'string' || m.content == null) { out.push(m); continue; }
      const blocks = [];
      for (const b of contentBlocks(m.content)) {
        if (b.type !== 'image') { blocks.push(b); continue; }
        const url = await hostRef(b.data ? { data: b.data, mimeType: b.mimeType } : b.url);
        images.push(url);
        blocks.push({ type: 'image', url, data: null, mimeType: b.mimeType });
      }
      out.push({ ...m, content: blocks });
    }
    return { messages: out, images };
  }

  function jobResult(kind, job, wait) {
    const finish = async (j) => {
      const done = j.status === 'done' ? j : await h.waitForJob(j.id);
      if (!done.url) throw new HermosoError('The render finished without a file.', { code: 'no_output', provider: 'hosted', details: done });
      return media(kind, { url: done.url, mimeType: null, model: done.model, provider: 'hosted', jobId: done.id, posterUrl: done.poster_url || null });
    };
    if (wait === false) return { kind, url: null, id: job.id, status: job.status, provider: 'hosted', job, wait: () => finish(job) };
    return finish(job);
  }

  return {
    id: 'hosted',
    capabilities,
    refSyntax: 'positional',
    client: h,
    /** Replace the static capabilities with the live catalog. */
    async refresh() {
      const list = await h.listModels();
      const rows = Array.isArray(list?.data) ? list.data : [];
      const pick = (type) => rows.filter((m) => m.type === type).map((m) => ({
        id: m.id, label: m.label || m.id, aspects: m.aspect_ratios || [], durations: m.durations || undefined,
        sizes: m.image_sizes || undefined, audio: m.audio ?? undefined, needsReference: !!m.needs_reference, featured: !!m.featured, default: !!m.default,
        videoEdit: !!(m.video_edit || m.edit_only), editOnly: !!m.edit_only,
      }));
      const img = pick('image'); const vid = pick('video');
      const union = (ms, f) => [...new Set(ms.flatMap((m) => m[f] || []))];
      if (img.length) Object.assign(capabilities.image, { models: img, anyModel: false, aspects: union(img, 'aspects') });
      if (vid.length) Object.assign(capabilities.video, { models: vid, anyModel: false, aspects: union(vid, 'aspects'), durations: union(vid, 'durations').sort((a, b) => a - b), audio: vid.some((m) => m.audio), videoEdit: true });
      return capabilities;
    },
    image: {
      get capabilities() { return capabilities.image; },
      async generate({ prompt, refs = [], aspect, model, size, useBrand = false, wait = true } = {}) {
        checkAgainst('image', { aspect, refs, model }, capabilities.image, 'hosted');
        const refUrls = refs.length ? await Promise.all(refs.map(hostRef)) : undefined;
        const job = await h.createGeneration({ type: 'image', prompt, model, aspect_ratio: aspect, image_size: size, ref_images: refUrls, use_brand: useBrand });
        return jobResult('image', job, wait);
      },
    },
    video: {
      get capabilities() { return capabilities.video; },
      async generate({ prompt, refImage, video, durationSeconds, aspect, model, audio, wait = true } = {}) {
        checkAgainst('video', { aspect, refImage, video, durationSeconds: video ? undefined : durationSeconds, model }, capabilities.video, 'hosted');
        const ref = refImage ? await hostRef(refImage) : undefined;
        if (video) {
          const src = await hostVideo(video);
          const r = await h.post('/v1/edits', { video: src, instruction: prompt, ...(ref ? { reference: ref } : {}), ...(audio === false ? { keep_audio: false } : {}) }, { idempotencyKey: crypto.randomUUID() });
          if (!r?.job_id) throw new HermosoError(r?.quote?.refused || 'The edit did not start.', { code: 'refused', provider: 'hosted', details: r });
          return jobResult('video', r.job || { id: r.job_id, status: 'queued' }, wait);
        }
        const job = await h.createGeneration({ type: 'video', prompt, model, aspect_ratio: aspect, duration_seconds: durationSeconds, ref_image: ref });
        return jobResult('video', job, wait);
      },
    },
    voice: {
      get capabilities() { return capabilities.voice; },
      async speak({ text, voice, model } = {}) {
        if (!text) throw new HermosoError('Nothing to speak.', { code: 'bad_request', param: 'text' });
        const r = await h.callTool('generate_voice', { text, ...(voice ? { voice } : {}), ...(model ? { engine: model } : {}) });
        const d = r?.data || {};
        if (!d.audio) throw new HermosoError(r?.text || 'No audio came back.', { code: 'no_output', provider: 'hosted' });
        return media('audio', { url: d.audio, mimeType: 'audio/mpeg', model: d.model, provider: 'hosted', voice: d.voice ?? voice ?? null, durationSeconds: d.durationSeconds ?? null });
      },
    },
    text: {
      get capabilities() { return capabilities.text; },
      async complete({ system, messages = [], schema, model } = {}) {
        const hostedMsgs = await hostMessages(messages);
        let prompt = flatten(system, hostedMsgs.messages);
        if (schema) prompt += `\n\nAnswer with ONE JSON value only, no prose and no code fence, matching this JSON Schema:\n${JSON.stringify(schema)}`;
        const r = await h.callTool('generate_text', { prompt, raw: true, ...(hostedMsgs.images.length ? { images: hostedMsgs.images } : {}), ...(model ? { model } : {}) });
        const text = String(r?.data?.text ?? r?.text ?? '');
        return { text, json: schema ? parseJson(text, 'hosted') : null, model: r?.data?.model || model || null, provider: 'hosted', toolCalls: [] };
      },
    },
  };
}
