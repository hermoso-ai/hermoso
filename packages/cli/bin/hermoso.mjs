#!/usr/bin/env node
import { readFile, writeFile, mkdir, chmod } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
const CLI_VERSION = (() => { try { return createRequire(import.meta.url)('../package.json').version; } catch { return '0.0.0'; } })();

const CONFIG_DIR = path.join(os.homedir(), '.hermoso');
const CONFIG_FILE = path.join(CONFIG_DIR, 'config.json');

async function loadConfig() { try { return JSON.parse(await readFile(CONFIG_FILE, 'utf8')); } catch { return {}; } }
async function saveConfig(c) {
  await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 });
  try { await chmod(CONFIG_DIR, 0o700); } catch {}
  await writeFile(CONFIG_FILE, JSON.stringify(c, null, 2), { mode: 0o600 });
  try { await chmod(CONFIG_FILE, 0o600); } catch {}
}

function parse(argv) {
  const pos = [], flags = {};
  const set = (k, v) => {
    if (k === 'json' && Object.prototype.hasOwnProperty.call(flags, 'json') && (flags.json === true) !== (v === true)) {
      flags.json = v === true ? flags.json : v; flags.__jsonOut = true; return;
    }
    flags[k] = v;
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) {
      const eq = a.indexOf('=');
      if (eq >= 0) { set(a.slice(2, eq), a.slice(eq + 1)); }
      else if (i + 1 < argv.length && !argv[i + 1].startsWith('--')) { set(a.slice(2), argv[++i]); }
      else { set(a.slice(2), true); }
    } else pos.push(a);
  }
  return { pos, flags };
}

const die = (msg) => { console.error('✗ ' + msg); process.exit(1); };

function readSecret(prompt) {
  const stdin = process.stdin;
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    return new Promise((res, rej) => { let b = ''; stdin.setEncoding('utf8'); stdin.on('data', (c) => { b += c; }); stdin.on('end', () => res(b)); stdin.on('error', rej); });
  }
  process.stderr.write(prompt);
  return new Promise((res) => {
    let b = '';
    const done = (v) => { stdin.setRawMode(false); stdin.pause(); stdin.removeListener('data', on); process.stderr.write('\n'); res(v); };
    const on = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\r' || ch === '\n' || ch === '\u0004') return done(b);
        if (ch === '\u0003') { done(''); process.exit(130); }
        if (ch === '\u007f' || ch === '\b') b = b.slice(0, -1); else b += ch;
      }
    };
    stdin.setRawMode(true); stdin.setEncoding('utf8'); stdin.resume(); stdin.on('data', on);
  });
}

const ranViaNpx = (argv1 = process.argv[1], env = process.env) => /[\\/]_npx[\\/]/.test(String(argv1 || '')) || env.npm_command === 'exec';
async function npxTip(group) {
  if (group === 'mcp' || !ranViaNpx()) return;
  const mark = path.join(CONFIG_DIR, 'npx-tip');
  try { if (Date.now() - Number(await readFile(mark, 'utf8')) < 7 * 86400e3) return; } catch {   }
  try { await mkdir(CONFIG_DIR, { recursive: true }); await writeFile(mark, String(Date.now())); } catch {   }
  console.error('tip: this ran through npx, which asks the npm registry on every call. For an agent or a server making many calls, install once with `npm install -g hermoso@' + CLI_VERSION + '` and run `hermoso` directly: npm rate-limits busy machines (an HTTP 429 from npm, before Hermoso is reached).');
}

async function main() {
  const { pos, flags } = parse(process.argv.slice(2));
  const [group, sub] = pos;
  const cfg = await loadConfig();

  if (group === 'auth') {
    if (sub === 'logout') { await saveConfig({}); return console.log('✓ Logged out (cleared ~/.hermoso/config.json)'); }
    const apiBase = (flags.url || cfg.apiBase || 'https://app.hermoso.ai').replace(/\/$/, '');
    const profile = flags.profile || (cfg.profile && cfg.profile !== 'default' ? cfg.profile : '');
    const isLocal = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:|\/|$)/.test(apiBase);
    if (flags.token === '-' || flags.token === true || flags['token-stdin']) {
      const key = String(await readSecret('Paste your Hermoso key (hmk_…), then press Enter: ') || '').trim();
      if (!key) return die('No key was given on stdin. Pipe one in (for example: pbpaste | hermoso auth login --token -), or set HERMOSO_TOKEN instead.');
      await saveConfig({ apiBase, token: key, profile });
      return console.log(`✓ Signed in — key stored (~/.hermoso/config.json). API: ${apiBase}`);
    }
    if (flags.token) {
      console.error('tip: a key typed on the command line is kept in your shell history. Next time pipe it in with `hermoso auth login --token -`, or set HERMOSO_TOKEN.');
      await saveConfig({ apiBase, token: String(flags.token), profile }); return console.log(`✓ Signed in — key stored (~/.hermoso/config.json). API: ${apiBase}`);
    }
    const wantDevice = !!(flags.device || flags.resume || flags['no-wait']);
    if (sub === 'login' && (wantDevice || (!isLocal && noBrowserHere()))) {
      if (!wantDevice) console.log('No browser on this machine, so this uses a sign-in link and code instead (hermoso auth login --device).');
      let pending;
      if (flags.resume) {
        pending = await loadPending();
        if (!pending) return die('No sign-in is waiting. Start one with: hermoso auth login --device');
        if (pending.exp < Date.now()) { await clearPending(); return die('That sign-in expired. Start a new one with: hermoso auth login --device'); }
      } else {
        try { pending = await deviceStart(apiBase); } catch (e) { return die(e.message); }
        await savePending(pending);
        printDeviceCode(pending, { json: !!flags.json, wait: !flags['no-wait'] });
        if (flags['no-wait']) return;
      }
      let key; try { key = await devicePoll(pending); } catch (e) { await clearPending(); return die(e.message); }
      await clearPending();
      await saveConfig({ apiBase: pending.apiBase || apiBase, token: key, profile });
      return console.log(`✓ Signed in — key stored (~/.hermoso/config.json). API: ${pending.apiBase || apiBase}`);
    }
    if (isLocal) { await saveConfig({ apiBase, token: '', profile }); return console.log(`✓ Local dev — no auth required. API: ${apiBase}`); }
    if (sub === 'login') {
      const key = await browserLogin(apiBase);
      if (!key) return die(`Sign-in didn’t complete. Re-run "hermoso auth login". No browser on this machine? Run "hermoso auth login --device" to sign in with a link and a code on any device, or pipe a key in: hermoso auth login --token -  (create one at https://app.hermoso.ai/?tab=api-keys, the API, MCP & CLI tab under Terminal & API keys).`);
      await saveConfig({ apiBase, token: key, profile });
      return console.log(`✓ Signed in — key stored (~/.hermoso/config.json). API: ${apiBase}`);
    }
    await saveConfig({ apiBase, token: cfg.token || '', profile });
    return console.log(`✓ Saved. API: ${apiBase}${cfg.token ? ' · token stored' : ''}`);
  }
  if (group === 'version' || flags.version) {
    console.log(`hermoso-cli ${CLI_VERSION} · API ${cfg.apiBase || process.env.HERMOSO_API_BASE || 'https://app.hermoso.ai'} · ${cfg.token || process.env.HERMOSO_TOKEN ? 'authed' : 'not signed in — run: hermoso auth login'}`);
    return;
  }

  await npxTip(group);
  process.env.HERMOSO_API_BASE = process.env.HERMOSO_API_BASE || cfg.apiBase || 'https://app.hermoso.ai';
  const _envKeyIsAnother = !!(process.env.HERMOSO_TOKEN && cfg.token && process.env.HERMOSO_TOKEN !== cfg.token);
  if (cfg.token && !process.env.HERMOSO_TOKEN) process.env.HERMOSO_TOKEN = cfg.token;
  if (cfg.profile && cfg.profile !== 'default' && !process.env.HERMOSO_PROFILE && !_envKeyIsAnother) {
    const { resolveSavedProfile } = await import('./saved-profile.mjs');
    const r = await resolveSavedProfile(cfg, { apiBase: process.env.HERMOSO_API_BASE, token: process.env.HERMOSO_TOKEN });
    if (r.warning) console.error(r.warning);
    if (r.changed) { try { await saveConfig(r.cfg); } catch {} }
    if (r.profile) { process.env.HERMOSO_PROFILE = r.profile; process.env.HERMOSO_PROFILE_SAVED = '1'; }
  }
  if (cfg.owner && !process.env.HERMOSO_OWNER) process.env.HERMOSO_OWNER = cfg.owner;

  if (group === 'mcp') { await import('../mcp/hermoso-mcp.mjs'); return; }

  const api = await import('../mcp/client.mjs');
  const out = (label, data) => { if (flags.json) console.log(JSON.stringify(data, null, 2)); else console.log(label); };
  const absUrl = (u) => (u && u.startsWith('/') ? api.API_BASE + u : u);

  if (['generate', 'gen', 'create', 'ads', 'research', 'competitors'].includes(group)) {
    const { notForReal } = await import('../mcp/arg-guard.mjs');
    const asked = Object.keys(flags).filter((k) => k !== 'json' && notForReal(k, flags[k]));
    if (asked.length) return die(`NOTHING WAS DONE: \`hermoso ${group}\` has no ${asked.map((k) => `--${k}`).join(' or ')}, so nothing was made and nothing was charged. For the price first, run the tool itself: hermoso call <tool_name> --json '{…,"get_cost":true}' (hermoso tools lists them).`);
  }
  try {
    switch (group) {
      case 'capabilities': case 'caps': {
        const d = await api.apiGet('/api/generate/status');
        if (flags.json) return console.log(JSON.stringify(d, null, 2));
        console.log('IMAGE models:'); (d.options?.image?.models || []).forEach(m => console.log(`  ${m.id.padEnd(18)} ${m.label} · ${m.credits}cr${m.best ? ' ★best' : ''}${m.aspectRatios?.length ? ` · aspect ${m.aspectRatios.join(' ')}` : ''}`));
        console.log('VIDEO models:'); (d.options?.video?.models || []).forEach(m => console.log(`  ${m.id.padEnd(18)} ${m.label} · ${(m.durations || []).join('/')}s`));
        console.log(`flags: canEdit=${d.canEdit} canAvatar=${d.canAvatar} canPublish=${d.canPublish}`);
        console.log(`recipes: ${(d.recipes || []).map(r => r.id).join(', ')}`);
        return;
      }
      case 'credits': { const d = await api.apiGet('/api/credits');
        const bal = d.accountBalance ?? d.balance;
        if (bal == null && api.signedOut()) return die(api.SIGN_IN_HINT);
        let _pl = ''; try { _pl = (await import('../mcp/tools.mjs')).planLimitsLine(d); } catch {}
        return out(`Balance: ${bal ?? '—'} credits${_pl ? `\n${_pl}` : ''}`, d); }
      case 'limits': {
        const reg = await import('../mcp/registry.mjs');
        if (sub === 'set') {
          const lim = flags.limit;
          if (lim === undefined || lim === true) return die('usage: hermoso limits set --limit <credits|none> [--brand <id>] [--member <email>]');
          const n = /^(none|null|off|remove)$/i.test(String(lim)) ? null : Number(lim);
          if (n !== null && !(Number.isInteger(n) && n >= 0)) return die('--limit is a whole number of credits, or none to remove the limit.');
          const { limit: _l, ...rest } = flags; return await runTool(reg, 'set_credit_limit', { ...rest, args: JSON.stringify({ limit: n }) }, []);
        }
        if (sub && sub !== 'get') return die('usage: hermoso limits [--brand <id>]   ·   hermoso limits set --limit <credits|none> [--brand <id>] [--member <email>]');
        return await runTool(reg, 'get_credit_limits', flags, []);
      }
      case 'brand': {
        if (!sub) { const reg = await import('../mcp/registry.mjs'); return await runTool(reg, 'get_brand', flags, []); }
        if (sub !== 'draft') return die('usage: hermoso brand            the saved profile (a brand, creator or personal workspace)\n       hermoso brand draft (--domain <d> | --description <t> | --social <h> --platform <p>)');
        const body = flags.domain ? { domain: flags.domain } : flags.description ? { description: flags.description } : flags.social ? { socialHandle: flags.social, platform: flags.platform || 'instagram' } : null;
        if (!body) return die('give --domain, --description, or --social');
        const { social: _s, ...rest } = flags;
        const reg = await import('../mcp/registry.mjs');
        const args = { ...rest, ...(body.socialHandle ? { socialHandle: body.socialHandle, platform: body.platform } : {}) };
        return await runTool(reg, 'draft_brand', args);
      }
      case 'create': {
        if (!flags.product) return die('usage: hermoso create --brand <b> --product <p> [--format auto|image|video] [--recipe <id>]');
        const d = await api.apiPost('/api/create', { brand: { name: flags.brand || '' }, product: flags.product, format: flags.format || 'auto', recipe: flags.recipe || '', reference: flags.reference ? { url: flags.reference } : null, language: flags.language || '' });
        const c = d.creative || d;
        if (flags.json) return console.log(JSON.stringify(c, null, 2));
        console.log(`Concept (${c.format}${c.recipe_label ? ' · ' + c.recipe_label : ''}): ${c.concept}`);
        console.log(`Headline: ${c.copy?.[0]?.headline || ''}`);
        console.log(`Render with: ${c.format === 'video' ? c.vmodel : c.imodel || 'default'}  →  hermoso generate ${c.format === 'video' ? 'video' : 'image'} --prompt "…"`);
        return;
      }
      case 'generate': case 'gen': {
        const wait = flags.wait !== false && flags.wait !== 'false';
        if (sub === 'image') {
          if (!flags.prompt) return die('--prompt required');
          const refs = []; for (const k of ['ref', 'refs']) if (flags[k]) refs.push(...String(flags[k]).split(','));
          const refImages = refs.length ? (await Promise.all(refs.map(api.toRef))).filter(Boolean) : undefined;
          const d = await api.apiPost('/api/generate/image', { prompt: flags.prompt, refImages, aspectRatio: flags.aspect, model: flags.model });
          return out(`✓ Image: ${absUrl(d.image)}${d.model ? ` (${d.model})` : ''}`, { ...d, image: absUrl(d.image) });
        }
        const type = sub;
        if (!['video', 'avatar', 'stitch'].includes(type)) return die('usage: hermoso generate image|video|avatar|stitch …');
        let input = {};
        if (type === 'video') { if (!flags.prompt) return die('--prompt required'); input = { prompt: flags.prompt, refImage: flags.ref ? await api.toRef(flags.ref) : undefined, durationSeconds: flags.duration ? +flags.duration : undefined, aspectRatio: flags.aspect, model: flags.model, resolution: flags.resolution, ttsScript: flags.tts, ttsVoice: flags.voice, musicMood: flags.music }; }
        else if (type === 'avatar') { if (!flags.image || !flags.script) return die('--image and --script required'); input = { image: await api.toRef(flags.image), script: flags.script, voice: flags.voice, resolution: flags.resolution }; }
        else if (type === 'stitch') { if (!flags.scenes) return die('--scenes <file.json> required'); input = { scenes: JSON.parse(await readFile(flags.scenes, 'utf8')), aspectRatio: flags.aspect, voiceover: flags.voiceover, voice: flags.voice, resolution: flags.resolution }; }
        const job = await api.submitJob(type, input, { label: 'cli ' + type });
        if (!wait) return out(`Queued job ${job.id} — poll with: hermoso jobs get ${job.id} --wait`, job);
        process.stderr.write(`rendering (job ${job.id})…`);
        const { result } = await api.pollJob(job.id, { timeoutMs: +(flags['wait-timeout'] || 600) * 1000, intervalMs: +(flags['wait-interval'] || 3) * 1000, onTick: () => process.stderr.write('.') });
        process.stderr.write('\n');
        const url = absUrl(result?.video || result?.image || result?.url);
        return out(`✓ ${type}: ${url}${result?.model ? ` (${result.model})` : ''}`, { ...result, url });
      }
      case 'jobs': {
        if (sub === 'get') { const id = pos[2]; if (!id) return die('usage: hermoso jobs get <id> [--wait]'); if (flags.wait) { const { result } = await api.pollJob(id, { timeoutMs: 600000 }); return out(`✓ ${absUrl(result?.video || result?.image || result?.url)}`, result); } const j = await api.getJob(id); return out(`${j.id} ${j.type} ${j.status}${j.progress ? ` ${Math.round(j.progress * 100)}%` : ''}${j.finishing === true ? ' (finishing at the model, not failed: check again later, do not re-run)' : ''}`, j); }
        const d = await api.apiGet('/api/jobs');
        if (flags.json) return console.log(JSON.stringify(d, null, 2));
        console.log(`${d.running} running.`); (d.jobs || []).slice(0, 15).forEach(j => console.log(`  ${j.id}  ${j.type.padEnd(7)} ${j.status}${j.finishing === true ? ' (finishing at the model)' : ''}`));
        return;
      }
      case 'competitors': { const domain = sub; if (!domain) return die('usage: hermoso competitors <domain> [--mode competitors|inspiration|company]'); const d = await api.apiPost('/api/inspire/competitors', { domain, mode: flags.mode || 'competitors' }); if (flags.json) return console.log(JSON.stringify(d, null, 2)); (d.candidates || []).forEach(c => console.log(`  ${c.name}  (${c.domain || '—'}, ${c.kind})`)); return; }
      case 'ads': {
        if (sub !== 'pull') return die('usage: hermoso ads pull (--company <n> | --domain <d>) [--platforms facebook,google,linkedin]');
        const d = await api.apiPost('/api/inspire/fanout', { companyName: flags.company, domain: flags.domain, platforms: flags.platforms ? String(flags.platforms).split(',') : ['facebook'], country: flags.country || 'US', limit: +flags.limit || 30, sort: flags.sort || 'longest_running' });
        return out('✓ pulled (use --json to see the ads)', d);
      }
      case 'research': { const q = sub || flags.query; if (!q) return die('usage: hermoso research "<request>"'); const d = await api.apiSSE('/api/explore/chat', { messages: [{ role: 'user', content: q }] }); if (flags.json) return console.log(JSON.stringify(d, null, 2)); console.log(d.reply || ''); console.log(`\n(${(d.results || []).length} ads found)`); return; }
      case 'fetch': { const url = sub; if (!url) return die('usage: hermoso fetch <url> [--out <name>]'); const r = await fetch(`${api.API_BASE}/api/download?url=${encodeURIComponent(url)}`); if (!r.ok) return die(`download failed (HTTP ${r.status})`); const buf = Buffer.from(await r.arrayBuffer()); const name = flags.out || path.basename(url.split(/[?#]/)[0]) || 'asset'; await writeFile(name, buf); return console.log(`✓ saved ${name} (${buf.length} bytes)`); }
      case 'bug': case 'feature': {
        const tool = group === 'bug' ? 'report_bug' : 'request_feature';
        const text = [sub, ...pos.slice(2)].filter(Boolean).join(' ').trim() || String(flags.summary || '').trim();
        if (!text) return die(`usage: hermoso ${group} "what happened" [--details "…"]${group === 'bug' ? ' [--severity low|medium|high]' : ''}`);
        const firstSentence = (text.split(/(?<=[.!?])\s/)[0] || text).trim();
        const preset = {
          summary: String(flags.summary || firstSentence).slice(0, 200),
          details: String(flags.details || text),
          ...(group === 'bug' && flags.severity ? { severity: String(flags.severity) } : {}),
        };
        const reg = await import('../mcp/registry.mjs');
        return await runTool(reg, tool, flags, [], preset);
      }
      case 'tools': {
        const reg = await import('../mcp/registry.mjs');
        const name = sub;
        if (name) return await printToolSchema(reg, name, flags);
        const inv = reg.inventory();
        const q = String(flags.search || flags.grep || '').toLowerCase();
        const wantGroup = flags.group ? String(flags.group).toLowerCase() : '';
        if (wantGroup && !reg.TOOL_GROUP_NAMES.includes(wantGroup)) {
          return die(`Unknown group "${wantGroup}". Groups: ${reg.TOOL_GROUP_NAMES.join(', ')}.`);
        }
        const order = (g) => { const i = reg.TOOL_GROUP_NAMES.indexOf(g); return i < 0 ? 99 : i; };
        const rows = inv.filter((t) => (!wantGroup || t.group === wantGroup)
          && (!q || t.name.includes(q) || t.description.toLowerCase().includes(q) || (t.title || '').toLowerCase().includes(q)))
          .sort((a, b) => order(a.group) - order(b.group) || a.name.localeCompare(b.name));
        if (!rows.length && q && /\s/.test(q.trim())) {
          const { client, close } = await reg.openRegistry();
          try {
            const r = await client.callTool({ name: 'find_tools', arguments: { query: q, limit: 8, ...(wantGroup ? { group: wantGroup } : {}) } }, undefined, { timeout: cliCallTimeoutMs(process.env.HERMOSO_CALL_TIMEOUT_MS) });
            const hits = (r.structuredContent?.tools || []).map((t) => t.name);
            const priceOf = new Map((r.structuredContent?.tools || []).map((t) => [t.name, t.price || '']));
            if (hits.length) {
              if (flags.names) return console.log(hits.join('\n'));
              if (flags.json === true) return console.log(JSON.stringify(hits.map((n) => inv.find((t) => t.name === n)).filter(Boolean), null, 2));
              const byName = new Map(inv.map((t) => [t.name, t]));
              console.log(`No tool contains "${q}" word for word; closest by meaning:`);
              for (const n of hits) { const t = byName.get(n); console.log(`  ${n}${t ? `  (${t.group})  ${String(t.title || t.description || '').split(/(?<=[.!?])\s/)[0].slice(0, 110)}` : ''}${priceOf.get(n) ? `  · ${priceOf.get(n)}` : ''}`); }
              console.log(`\nRead one with: hermoso tools <name>`);
              return;
            }
          } finally { await close(); }
        }
        if (flags.json === true) return console.log(JSON.stringify(rows, null, 2));
        if (flags.names) return console.log(rows.map((t) => t.name).join('\n'));
        if (!rows.length) return console.log(`No tool matches${wantGroup ? ` in ${wantGroup}` : ''}${q ? ` "${q}"` : ''}. Try: hermoso tools`);
        const counts = {};
        for (const t of inv) counts[t.group] = (counts[t.group] || 0) + 1;
        console.log(`${inv.length} tools · ${reg.TOOL_GROUP_NAMES.map((g) => `${g}(${counts[g] || 0})`).join(' ')}`);
        if (rows.length !== inv.length) console.log(`showing ${rows.length}`);
        const width = Math.max(40, (process.stdout.columns || 100) - 30);
        let last = null;
        for (const t of rows) {
          if (t.group !== last) {
            const blurb = reg.TOOL_GROUPS[t.group] || '';
            console.log(`\n${t.group}${blurb ? `  ${blurb}` : ''}`);
            last = t.group;
          }
          const one = t.description.split(/(?<=[.!?])\s|\n/)[0].trim();
          console.log(`  ${t.name.padEnd(34)} ${one.length > width ? one.slice(0, width - 1) + '…' : one}`);
        }
        console.log(`\nhermoso tools <name>            one tool's full schema`);
        console.log(`hermoso call <name> --json '{…}'  run it`);
        return;
      }
      case 'call': {
        if (!sub) return die(`usage: hermoso call <tool_name> --json '{"key":"value"}'   ·   hermoso tools  lists them`);
        const reg = await import('../mcp/registry.mjs');
        return await runTool(reg, sub, flags, pos.slice(2));
      }
      default:
      {
        if (group) {
          const reg = await import('../mcp/registry.mjs');
          if (reg.inventory().some((t) => t.name === group)) return await runTool(reg, group, flags, pos.slice(1));
        }
        console.log(`hermoso <command>
  auth login [--url <base>] [--token -]     credits          capabilities   (--token - reads the key from stdin)
  limits   ·   limits set --limit <credits|none> [--brand] [--member]   monthly credit limits per brand / member
  auth login --device [--no-wait | --resume]   no browser here: sign in with a link + code on any device
  brand   ·   brand draft (--domain|--description|--social …)  create --brand --product [--format]
  generate image --prompt [--ref] [--model] [--aspect]        generate video|avatar|stitch … [--wait]
  jobs list | jobs get <id> [--wait]                          competitors <domain>
  ads pull (--company|--domain)                               research "<request>"
  fetch <url> [--out]                                         mcp   (run the stdio MCP server)
  bug "what broke" [--details] [--severity]                   feature "what you need" [--details]
  version

The full tool surface (every tool the MCP server has):
  tools [--group <g>] [--search <q>] [--names]               list every tool, name + one line
  tools <name>                                               that tool's full input schema
  call <name> --json '{"key":"value"}'                       run it
  <name> --key value                                         same thing, shorter
add --json to any command for machine output.`);
        if (group) console.error(`\n✗ Unknown command "${group}". It is not a subcommand and not a tool name. Try: hermoso tools --search ${JSON.stringify(String(group).slice(0, 24))}`);
        if (group) process.exitCode = 1;
        return;
      }
    }
  } catch (e) {
    let m = e?.message || String(e);
    try { const H = await import('../mcp/tool-hints.mjs'); const r = H.realFaceRemedyOf(e); if (r) m = H.realFaceText(r, m); } catch {   }
    die(m);
  }
}

const CALL_FLAGS = new Set(['json', 'args', 'args-file', 'structured', '__jsonOut']);

const CLI_CALL_TIMEOUT_MS = 20 * 60 * 1000;
function cliCallTimeoutMs(env) {
  const n = Number(env);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : CLI_CALL_TIMEOUT_MS;
}

async function readArgsPayload(flags) {
  let src = null;
  if (typeof flags.args === 'string') src = flags.args;
  else if (typeof flags.json === 'string') src = flags.json;
  if (flags['args-file']) src = await readFile(String(flags['args-file']), 'utf8');
  if (src === '-') src = await new Promise((res, rej) => { let b = ''; process.stdin.setEncoding('utf8'); process.stdin.on('data', (c) => { b += c; }); process.stdin.on('end', () => res(b)); process.stdin.on('error', rej); });
  if (src == null || String(src).trim() === '') return {};
  let parsed;
  try { parsed = JSON.parse(src); }
  catch (e) { throw new Error(`arguments are not valid JSON: ${e.message}. Wrap the whole object in single quotes: --json '{"key":"value"}'`); }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('arguments must be a JSON object, e.g. --json \'{"key":"value"}\'');
  return parsed;
}

async function printToolSchema(reg, name, flags) {
  const { client, close } = await reg.openRegistry({ connectors: await reg.litFlags(name) });
  try {
    const all = await reg.listTools(client);
    const tool = all.find((t) => t.name === name);
    if (!tool) return die(suggestTool(reg, name));
    const group = reg.inventory().find((t) => t.name === name)?.group || '?';
    if (flags.json === true) return console.log(JSON.stringify({ ...tool, group }, null, 2));
    console.log(`${tool.name}   [${group}]${tool.title ? '  ·  ' + tool.title : ''}`);
    const price = reg.offlinePrice?.(name, group);
    if (price) console.log(`Price: ${price}`);
    console.log(`\n${tool.description || ''}\n`);
    const fields = reg.schemaFields(tool.inputSchema);
    if (!fields.length) console.log('Arguments: none.');
    else {
      console.log('Arguments:');
      const width = Math.max(40, (process.stdout.columns || 100) - 40);
      for (const f of fields) {
        const head = `  ${f.required ? '*' : ' '} ${f.name}${f.type ? ` <${f.type}>` : ''}`;
        const d = f.enum ? `one of: ${f.enum.join(' | ')}` : f.description;
        console.log(`${head.padEnd(38)} ${d.length > width ? d.slice(0, width - 1) + '…' : d}`);
      }
      console.log('  (* = required)');
    }
    const req = fields.filter((f) => f.required);
    const example = Object.fromEntries(req.map((f) => [f.name, f.enum ? f.enum[0] : f.type === 'number' || f.type === 'integer' ? 0 : f.type === 'boolean' ? true : f.type === 'array' ? [] : '…']));
    console.log(`\nhermoso call ${tool.name} --json '${JSON.stringify(example)}'`);
    console.log(`hermoso tools ${tool.name} --json      the raw JSON Schema`);
  } finally { await close(); }
}

function suggestTool(reg, name) {
  if (reg.isFlaggedOff?.(name)) return `${name} is not switched on for this brand: it needs a connection this brand has not made (hermoso list_connectors shows what is connected), or the feature is not open yet.`;
  const inv = reg.inventory();
  const needle = String(name).toLowerCase();
  const near = inv.filter((t) => t.name.includes(needle) || needle.includes(t.name.split('_')[0])).slice(0, 6).map((t) => t.name);
  return `No tool named "${name}".${near.length ? ` Did you mean: ${near.join(', ')}?` : ''} Run: hermoso tools --search ${JSON.stringify(needle.slice(0, 24))}`;
}

async function runTool(reg, name, flags, extraPos = [], preset = null) {
  const { client, close } = await reg.openRegistry({ connectors: await reg.litFlags(name) });
  try {
    const all = await reg.listTools(client);
    const tool = all.find((t) => t.name === name);
    if (!tool) return die(suggestTool(reg, name));
    const args = { ...(preset || {}), ...(await readArgsPayload(flags)) };
    const bad = [];
    for (const [k, v] of Object.entries(flags)) {
      if (CALL_FLAGS.has(k)) continue;
      const c = reg.coerceArg(tool.inputSchema, k, v, name);
      if (c.ok) { args[k] = c.value; continue; }
      bad.push(c.unknown ? `--${k} is not an argument of ${name}` : c.message);
    }
    if (extraPos.length) bad.push(`unexpected value${extraPos.length > 1 ? 's' : ''} ${extraPos.map((v) => JSON.stringify(v)).join(', ')} . Every argument is a --flag or goes inside --json`);
    if (bad.length) return die(`${bad.join('\n  ')}\n  Run: hermoso tools ${name}`);

    const res = await client.callTool({ name, arguments: args }, undefined, { timeout: cliCallTimeoutMs(process.env.HERMOSO_CALL_TIMEOUT_MS) });
    const text = (res.content || []).filter((c) => c.type === 'text').map((c) => c.text).join('\n');
    if (flags.json === true || flags.__jsonOut === true) console.log(JSON.stringify(res, null, 2));
    else if (flags.structured) console.log(JSON.stringify(res.structuredContent ?? null, null, 2));
    else if (text) console.log(text);
    else console.log(JSON.stringify(res.structuredContent ?? res, null, 2));
    if (res.isError) process.exitCode = 1;
  } finally { await close(); }
}

async function browserLogin(apiBase) {
  const http = await import('node:http');
  const crypto = await import('node:crypto');
  const state = crypto.randomBytes(16).toString('hex');
  return await new Promise((resolve) => {
    let done = false;
    const finish = (val) => { if (done) return; done = true; try { server.close(); } catch {} resolve(val); };
    const settle = (res, key, st) => {
      const ok = st === state && /^hmk_[A-Za-z0-9_-]{20,}$/.test(key);
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
      res.end(cliAuthPage(ok ? 'You’re signed in ✓' : 'Sign-in didn’t complete', ok ? 'Hermoso CLI is connected. You can close this tab and return to your terminal.' : 'Please close this tab and run the command again.'));
      finish(ok ? key : null);
    };
    const server = http.createServer((req, res) => {
      try {
        const u = new URL(req.url, 'http://127.0.0.1');
        if (u.pathname === '/favicon.ico') { res.writeHead(204); return res.end(); }
        if (u.pathname !== '/callback') { res.writeHead(404); return res.end(); }
        if (req.method === 'POST') {
          let body = '';
          req.on('data', (c) => { body += c; if (body.length > 4096) req.destroy(); });
          req.on('end', () => { let j = {}; try { j = JSON.parse(body || '{}'); } catch {} settle(res, String(j.key || ''), String(j.state || '')); });
          return;
        }
        if (u.searchParams.has('key') || u.searchParams.has('error')) return settle(res, u.searchParams.get('key') || '', u.searchParams.get('state') || '');
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
        res.end(cliAuthRelayPage());
      } catch { try { res.writeHead(500); res.end('error'); } catch {} finish(null); }
    });
    server.on('error', () => finish(null));
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      const authUrl = `${apiBase}/?cliauth=1&recv=2&port=${port}&state=${state}`;
      console.log(`\nOpening your browser to sign in…\nIf it doesn’t open, paste this into your browser:\n  ${authUrl}\n`);
      openBrowser(authUrl);
    });
    setTimeout(() => finish(null), 180000);
  });
}
const DEVICE_CLIENT_ID = 'hermoso-cli';
const DEVICE_GRANT = 'urn:ietf:params:oauth:grant-type:device_code';
const PENDING_FILE = path.join(CONFIG_DIR, 'device-pending.json');
function noBrowserHere(env = process.env, plat = process.platform) {
  if (env.HERMOSO_NO_BROWSER && env.HERMOSO_NO_BROWSER !== '0') return true;
  if (env.CI && env.CI !== 'false' && env.CI !== '0') return true;
  if (env.SSH_CONNECTION || env.SSH_TTY) return true;
  if (plat === 'linux' && !env.DISPLAY && !env.WAYLAND_DISPLAY) return true;
  return false;
}
async function oauthPost(url, form) {
  const r = await fetch(url, { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded', accept: 'application/json' }, body: new URLSearchParams(form).toString() });
  let j = null; try { j = await r.json(); } catch { j = null; }
  return { status: r.status, ok: r.ok, j: j || {} };
}
async function deviceStart(apiBase) {
  const ask = (clientId) => oauthPost(`${apiBase}/oauth/device_authorization`, { client_id: clientId });
  let clientId = DEVICE_CLIENT_ID, r;
  try { r = await ask(clientId); } catch (e) { throw new Error(`Could not reach ${apiBase} to start the sign-in (${e?.message || e}).`); }
  if (r.status === 401 && r.j.error === 'invalid_client') {
    const reg = await fetch(`${apiBase}/oauth/register`, { method: 'POST', headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ client_name: 'Hermoso CLI', redirect_uris: ['http://127.0.0.1/callback'], token_endpoint_auth_method: 'none', grant_types: ['authorization_code', DEVICE_GRANT] }) })
      .then((x) => x.json()).catch(() => ({}));
    if (!reg.client_id) throw new Error('Could not start the sign-in. Try again, or sign in with a key piped in: hermoso auth login --token -');
    clientId = reg.client_id; r = await ask(clientId);
  }
  if (!r.ok || !r.j.device_code) throw new Error(`Could not start the sign-in: ${r.j.error_description || r.j.error || 'HTTP ' + r.status}.`);
  const d = r.j;
  return { apiBase, clientId, deviceCode: d.device_code, userCode: d.user_code, link: d.verification_uri_complete || d.verification_uri, page: d.verification_uri,
    interval: Math.max(1, Number(d.interval) || 5), exp: Date.now() + (Number(d.expires_in) || 600) * 1000 };
}
function printDeviceCode(p, { json = false, wait = true } = {}) {
  const mins = Math.max(1, Math.round((p.exp - Date.now()) / 60000));
  if (json) return console.log(JSON.stringify({ link: p.link, code: p.userCode, expiresInMinutes: mins, next: wait ? 'waiting for approval' : 'hermoso auth login --device --resume' }));
  console.log(`\nTo sign in, open this link on any device (your phone works) and approve:\n  ${p.link}\nCode: ${p.userCode}  (the page shows the same code; it expires in ${mins} minutes)\n`);
  console.log(wait ? 'Waiting for approval…' : 'When it is approved, finish with: hermoso auth login --device --resume');
}
async function savePending(p) { await mkdir(CONFIG_DIR, { recursive: true, mode: 0o700 }); await writeFile(PENDING_FILE, JSON.stringify(p), { mode: 0o600 }); try { await chmod(PENDING_FILE, 0o600); } catch {} }
async function loadPending() { try { return JSON.parse(await readFile(PENDING_FILE, 'utf8')); } catch { return null; } }
async function clearPending() { try { const { unlink } = await import('node:fs/promises'); await unlink(PENDING_FILE); } catch {} }
async function devicePoll(p, { sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) {
  let interval = p.interval || 5;
  while (Date.now() < p.exp) {
    await sleep(interval * 1000);
    let r; try { r = await oauthPost(`${p.apiBase}/oauth/token`, { grant_type: DEVICE_GRANT, device_code: p.deviceCode, client_id: p.clientId }); } catch { continue; }
    if (r.ok && /^hmk_/.test(String(r.j.access_token || ''))) return r.j.access_token;
    const e = r.j.error;
    if (e === 'authorization_pending') continue;
    if (e === 'slow_down') { interval = Math.max(interval + 5, Number(r.j.interval) || 0); continue; }
    if (e === 'access_denied') throw new Error('The sign-in was cancelled on the approval page. Run "hermoso auth login --device" to try again.');
    if (e === 'expired_token') throw new Error('That sign-in expired before it was approved. Run "hermoso auth login --device" for a new link.');
    if (r.status >= 500) continue;
    throw new Error(`Sign-in failed: ${r.j.error_description || e || 'HTTP ' + r.status}.`);
  }
  throw new Error('That sign-in expired before it was approved. Run "hermoso auth login --device" for a new link.');
}
function openBrowser(url) {
  import('node:child_process').then(({ spawn }) => {
    const plat = process.platform;
    const cmd = plat === 'darwin' ? 'open' : plat === 'win32' ? 'cmd' : 'xdg-open';
    const args = plat === 'win32' ? ['/c', 'start', '', url] : [url];
    try { const c = spawn(cmd, args, { stdio: 'ignore', detached: true }); c.on('error', () => {}); c.unref(); } catch {}
  }).catch(() => {});
}
function cliAuthRelayPage() {
  return `<!doctype html><meta charset=utf-8><title>Hermoso CLI</title><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#f6f4ef;color:#1d1e1c;display:grid;place-items:center;min-height:100vh;margin:0"><p id=m>Finishing sign-in…</p><script>
(function(){var h=new URLSearchParams(location.hash.slice(1));try{history.replaceState(null,'',location.pathname);}catch(e){}
fetch('/callback',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({key:h.get('key')||'',state:h.get('state')||''})})
.then(function(r){return r.text()}).then(function(t){document.open();document.write(t);document.close();})
.catch(function(){document.getElementById('m').textContent='Sign-in did not complete. Return to your terminal and run: hermoso auth login';});})();
</script>`;
}
function cliAuthPage(title, body) {
  return `<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width,initial-scale=1"><title>Hermoso CLI</title><body style="font-family:system-ui,-apple-system,Segoe UI,sans-serif;background:#0e0e10;color:#f4f1ea;display:flex;min-height:100vh;align-items:center;justify-content:center;margin:0"><div style="text-align:center;max-width:420px;padding:32px"><div style="font-family:Georgia,'Times New Roman',serif;font-size:24px;font-weight:700;letter-spacing:-.5px;margin-bottom:18px">hermoso<span style="color:#d9714e">.ai</span></div><h1 style="font-size:20px;margin:14px 0 8px;font-weight:600">${title}</h1><p style="color:#a7a29a;line-height:1.55;font-size:15px">${body}</p></div></body>`;
}
main();
