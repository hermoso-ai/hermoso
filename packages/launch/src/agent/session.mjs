import { SYSTEM_PROMPT, TOOLS, JSON_PROTOCOL, turnPrompt } from './prompt.mjs';
import { createProject } from './project.mjs';
import { runChecks } from './checks.mjs';
import { parseJsonReply, replyText, guarded, imageBytes, extForType } from './util.mjs';
import { createContext } from '../context.mjs';
import { slugCheck } from '../site.mjs';

const MAX_RESULT_CHARS = 12_000;
const clip = (s, n = MAX_RESULT_CHARS) => { const t = String(s ?? ''); return t.length > n ? `${t.slice(0, n)}\n… (${t.length - n} more characters)` : t; };

/** Cookie jar for the http tool: name → value, from Set-Cookie answers. */
function cookieJar() {
  const m = new Map();
  return {
    header: () => [...m].map(([k, v]) => `${k}=${v}`).join('; '),
    take(res) {
      const list = typeof res.headers.getSetCookie === 'function' ? res.headers.getSetCookie() : (res.headers.get('set-cookie') ? [res.headers.get('set-cookie')] : []);
      for (const c of list) {
        const [pair, ...attrs] = c.split(';'); const i = pair.indexOf('='); if (i < 1) continue;
        const name = pair.slice(0, i).trim(), value = pair.slice(i + 1).trim();
        if (!value || attrs.some((a) => /^\s*max-age=0\s*$/i.test(a))) m.delete(name); else m.set(name, value);
      }
    },
    clear: () => m.clear(),
  };
}

/**
 * A build session.
 *   runtime   createLocalRuntime() the project is checked and previewed in
 *   slug      the project's name
 *   files     starting files ([{ path, content | bytes }]), e.g. a template or an existing site
 *   maxSteps  model calls per turn (default 40)
 *   ctx       createContext() options: { providers, hooks, apiKey, baseUrl, fetch }
 */
export async function createBuildSession({ runtime, slug, files = [], template = null, maxSteps = 40, textModel, imageModel, maxTokens = 16000, ...ctxOptions } = {}) {
  const c = slugCheck(slug); if (c.error) throw Object.assign(new Error(c.error), { status: 400 });
  const ctx = await createContext(ctxOptions);
  const project = createProject(files);
  const history = [];
  const memory = [];
  const undoStack = [];
  const jar = cookieJar();
  let last = null;
  let dirty = true;

  async function check() {
    const r = await runChecks({ runtime, slug: c.slug, project });
    last = r; dirty = false;
    return r;
  }

  async function exec(name, input = {}, emit) {
    switch (name) {
      case 'list_files': return JSON.stringify(project.list());
      case 'read_file': { const r = project.read(input.path); return r.binary ? `${r.path} is a binary file (${r.bytes} bytes).` : clip(r.content, 60_000); }
      case 'write_file': { const r = project.write(input.path, input.content); dirty = true; emit({ type: 'file', action: r.created ? 'create' : 'write', path: r.path }); return `${r.created ? 'Created' : 'Rewrote'} ${r.path} (${r.chars} characters).`; }
      case 'edit_file': { const r = project.edit(input.path, input.edits); dirty = true; emit({ type: 'file', action: 'edit', path: r.path, added: r.added, removed: r.removed }); return `Edited ${r.path} (+${r.added} −${r.removed} lines).`; }
      case 'delete_file': { const r = project.remove(input.path); dirty = true; emit({ type: 'file', action: 'delete', path: r.path }); return `Deleted ${r.path}.`; }
      case 'generate_image': {
        if (!ctx.providers?.image?.generate) return 'No image model is configured; use inline SVG or CSS instead.';
        const want = String(input.path || 'img/image.png');
        const out = await guarded(ctx, { event: 'generate.image', op: 'launch.image', units: { images: 1 }, meta: { aspect: input.aspect || '4:3' } }, () => ctx.providers.image.generate({ prompt: String(input.prompt || ''), refs: [], aspect: input.aspect || '4:3', model: imageModel }));
        const img = await imageBytes(out, ctx.fetch);
        if (!img) return 'The image model returned no image; use inline SVG or CSS instead.';
        if (img.url) return `The image could not be downloaded into the project; link it directly: ${img.url}`;
        const ext = extForType(img.type) || 'png';
        const p = want.replace(/\.[a-z0-9]+$/i, '') + '.' + ext;
        project.writeBytes(p, img.bytes); dirty = true;
        emit({ type: 'file', action: 'create', path: p.replace(/^\//, '') });
        return `Saved ${p.replace(/^\//, '')} (${img.bytes.length} bytes). Reference it as /${p.replace(/^\//, '')}.`;
      }
      case 'check': { emit({ type: 'check', status: 'running' }); const r = await check(); emit({ type: 'check', status: r.ok ? 'passed' : 'failed', report: r.report, previewUrl: r.previewUrl, version: r.version }); return r.report; }
      case 'http': {
        if (dirty || !last) { const r = await check(); emit({ type: 'check', status: r.ok ? 'passed' : 'failed', report: r.report, previewUrl: r.previewUrl, version: r.version }); if (r.problems.some((p) => /did not build|not valid JSON|does not parse/.test(p))) return `The site does not build yet, so it cannot be requested:\n${r.report}`; }
        if (input.fresh) jar.clear();
        const method = String(input.method || 'GET').toUpperCase();
        const headers = { accept: 'application/json, text/html;q=0.9', ...(input.headers || {}) };
        const cookie = jar.header(); if (cookie) headers.cookie = cookie;
        let body;
        if (input.json !== undefined) { headers['content-type'] = 'application/json'; body = JSON.stringify(input.json); }
        else if (input.form) { body = new FormData(); for (const [k, v] of Object.entries(input.form)) body.set(k, String(v)); }
        const res = await runtime.fetch(c.slug, String(input.path || '/'), { method, headers, body, redirect: 'manual' });
        jar.take(res);
        const text = await res.text();
        emit({ type: 'http', method, path: String(input.path || '/'), status: res.status });
        return `HTTP ${res.status}${res.headers.get('location') ? ` → ${res.headers.get('location')}` : ''}\ncontent-type: ${res.headers.get('content-type') || ''}\n\n${clip(text, 4000)}`;
      }
      default: throw Object.assign(new Error(`There is no tool named ${name}.`), { agentVisible: true });
    }
  }

  async function run(name, input, emit) {
    try { return { text: await exec(name, input || {}, emit), isError: false }; }
    catch (e) { return { text: `Error: ${e.message}`, isError: true }; }
  }

  /** One turn: the user's message → the agent works until the check passes (or maxSteps). */
  async function send(message, { onEvent = () => {} } = {}) {
    if (!ctx.providers?.text?.complete) throw Object.assign(new Error('No text model is configured: set HERMOSO_API_KEY (hosted models) or configure a text provider in @hermoso/core.'), { code: 'NO_TEXT_PROVIDER', status: 400 });
    const emit = (e) => { try { onEvent(e); } catch {  } };
    undoStack.push(project.snapshot());
    history.push({ role: 'user', text: String(message) });
    const first = memory.length === 0;
    const messages = [...memory, { role: 'user', content: turnPrompt({ message, files: project.list(), first, template: first ? template : null }) }];
    const system = `${SYSTEM_PROMPT}\n\n${JSON_PROTOCOL}`;
    let summary = null, steps = 0, finishRefusals = 0;
    while (steps < maxSteps && summary == null) {
      steps++;
      const out = await guarded(ctx, { event: 'launch.agent', op: 'launch.agent.step', units: { requests: 1 }, meta: { step: steps } }, () => ctx.providers.text.complete({ system, messages, tools: TOOLS, model: textModel, maxTokens }));
      const text = replyText(out);
      let calls = Array.isArray(out?.toolCalls) && out.toolCalls.length ? out.toolCalls.map((x, i) => ({ id: x.id || `call_${steps}_${i}`, name: x.name, input: x.input || {} })) : null;
      const native = !!calls;
      if (!calls) {
        const j = parseJsonReply(text);
        if (j && Array.isArray(j.actions)) calls = j.actions.map((a, i) => ({ id: `json_${steps}_${i}`, name: a.tool || a.name, input: a.input || a.args || {} }));
        if (j?.say) emit({ type: 'message', text: String(j.say) });
      } else if (text.trim()) emit({ type: 'message', text: text.trim() });
      if (!calls) calls = [{ id: `final_${steps}`, name: 'finish', input: { summary: text.trim() || 'Done.' }, implicit: true }];
      if (native) messages.push({ role: 'assistant', content: text, toolCalls: calls.map(({ id, name, input }) => ({ id, name, input })) });
      else messages.push({ role: 'assistant', content: text || JSON.stringify({ actions: calls }) });
      const results = [];
      for (const call of calls) {
        let r;
        if (call.name === 'finish') {
          if (dirty || !last) { const ck = await check(); emit({ type: 'check', status: ck.ok ? 'passed' : 'failed', report: ck.report, previewUrl: ck.previewUrl, version: ck.version }); }
          if (last.ok || finishRefusals >= 3) { summary = String(call.input.summary || 'Done.'); r = { text: 'Finished.', isError: false }; }
          else { finishRefusals++; r = { text: `Not finished: the check fails. Fix these first, then check again and finish.\n${last.report}`, isError: true }; }
        } else r = await run(call.name, call.input, emit);
        results.push({ call, ...r });
        if (summary != null) break;
      }
      if (native) for (const r of results) messages.push({ role: 'tool', toolCallId: r.call.id, content: r.text, isError: r.isError });
      else if (summary == null) messages.push({ role: 'user', content: `Results:\n${results.map((r, i) => `[${i + 1}] ${r.call.name}: ${r.text}`).join('\n\n')}` });
    }
    if (dirty || !last) await check();
    const changes = project.takeChanges();
    const ok = last.ok;
    const reply = summary ?? `I stopped after ${steps} steps without finishing. ${ok ? 'The site builds and passes its check.' : `The check still fails:\n${last.report}`}`;
    memory.push({ role: 'user', content: turnPrompt({ message, files: [], first }) .replace(/\n\nProject files now:[\s\S]*$/, '') }, { role: 'assistant', content: `${reply}\nFiles changed: ${changes.map((x) => `${x.path.slice(1)} (${x.kind})`).join(', ') || 'none'}.` });
    history.push({ role: 'assistant', text: reply, changes, ok, version: last.version, steps });
    const result = { reply, ok, changes, steps, check: { ok, report: last.report, problems: last.problems, warnings: last.warnings }, version: last.version, previewUrl: last.previewUrl };
    emit({ type: 'done', ...result });
    return result;
  }

  return {
    slug: c.slug, project, history, send,
    get lastCheck() { return last; },
    /** Put the files back to how they were before the last turn, and publish that. */
    async undo() {
      const snap = undoStack.pop(); if (!snap) throw Object.assign(new Error('There is nothing to undo.'), { status: 400 });
      project.restore(snap); project.takeChanges(); dirty = true;
      history.push({ role: 'assistant', text: 'Undid the last change.', changes: [] });
      memory.push({ role: 'user', content: 'Undo the last change.' }, { role: 'assistant', content: 'Undid it: the files are back to how they were before that request.' });
      const r = await check();
      return { ok: r.ok, version: r.version, previewUrl: r.previewUrl };
    },
    /** Run the check now (e.g. after the user edited a file by hand). */
    check: async () => check(),
    writeFile(path, content) { const r = project.write(path, content); dirty = true; project.takeChanges(); return r; },
  };
}
