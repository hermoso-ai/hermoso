import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import nodePath from 'node:path';
import zlib from 'node:zlib';

export const squash = (s) => String(s).normalize('NFKD').toLowerCase().replace(/[^a-z0-9]/g, '');
export const camelSplit = (s) => String(s).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');
const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const sha = (salt, s) => crypto.createHash('sha256').update(`${salt}\u0000${s}`).digest('hex');

/** A glob (`**`, `*`, `?`) as an anchored regex over a forward-slash path. */
export function globRe(glob) {
  let out = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') { i++; out += '(?:.*/)?'; } else out += '.*';
    } else if (c === '*') out += '[^/]*';
    else if (c === '?') out += '[^/]';
    else out += esc(c);
  }
  return new RegExp(`^${out}$`);
}
export const matchesAny = (p, globs = []) => globs.some((g) => globRe(g).test(p));

/** allowlist.json `lines`: (path, line) -> true when that exact trimmed line is allowed in that one file. */
export function lineAllowance(allowlist) {
  const lineSha = (s) => crypto.createHash('sha256').update(s).digest('hex');
  return (p, line) => line != null && line.trim().length > 0 && (allowlist.lines || []).some((a) => a.path === p && a.sha256 === lineSha(line.trim()));
}

function termRegex(term, caseSensitive) {
  const body = esc(term.trim()).replace(/\s+/g, '[\\s._-]*');
  const edge = (ch) => (/[0-9]/.test(ch) ? '[A-Za-z0-9]' : '[A-Za-z]');
  const t = term.trim();
  return new RegExp(`(?<!${edge(t[0])})${body}(?!${edge(t[t.length - 1])})`, caseSensitive ? 'g' : 'gi');
}

/**
 * Compile rules. `publicRules` is rules.json; `denylist` is the private file (plain) or its CI export (hashed).
 * Returns an object the scan functions take. Throws on an invalid rule: a rule that cannot run is not a pass.
 */
export function compile(publicRules = {}, denylist = {}) {
  const terms = [];
  const hashed = { salt: denylist.salt || '', word: new Map(), squash: new Map(), cs: new Map() };
  for (const t of denylist.terms || []) {
    if (t.h) {
      const map = t.caseSensitive ? hashed.cs : (t.mode === 'word' ? hashed.word : hashed.squash);
      const shaped = t.mode === 'word' && Number.isInteger(t.n) && t.n > 0 && Number.isInteger(t.w) && t.w >= 0 && typeof t.p === 'string';
      map.set(t.h, [...(map.get(t.h) || []), shaped ? { category: t.category, n: t.n, w: t.w, p: t.p } : { category: t.category, n: null }]);
      continue;
    }
    const sq = squash(t.term);
    if (!sq) continue;
    const mode = t.mode || (sq.length >= 7 ? 'squash' : 'word');
    terms.push({ category: t.category, mode, sq, re: mode === 'word' ? termRegex(t.term, !!t.caseSensitive) : null, text: t.term });
  }
  const phones = new Set((denylist.phones || []).map((p) => (String(p).length === 64 ? p : String(p).replace(/\D/g, ''))));
  const phoneHashed = !!denylist.salt;
  const rx = (list, kind) => (list || []).map((p, i) => ({
    id: p.id || `${kind}-${i}`, category: p.category || kind, re: new RegExp(p.re, (p.flags || '').replace('g', '') + 'g'),
    exceptPaths: p.exceptPaths || [], onlyText: !!p.onlyText,
  }));
  const allow = {
    emails: new Set([...(publicRules.allow?.emails || []), ...(denylist.allow?.emails || [])].map((e) => e.toLowerCase())),
    phones: new Set([...(publicRules.allow?.phones || []), ...(denylist.allow?.phones || [])].map((x) => String(x).replace(/\D/g, ''))),
    emailDomains: new Set([...(publicRules.allow?.emailDomains || []), ...(denylist.allow?.emailDomains || [])].map((e) => e.toLowerCase())),
    ids: new Set([...(publicRules.allow?.ids || []), ...(denylist.allow?.ids || [])].map(String)),
  };
  const allowPhrases = [...(publicRules.allow?.phrases || []), ...(denylist.allow?.phrases || [])]
    .map((ph) => new RegExp(esc(ph.trim()).replace(/[\s_-]+/g, '[\\s._-]*'), 'gi'));
  const cues = (denylist.copyCues || []).filter(Boolean);
  return {
    terms, hashed, phones, phoneHashed, allowPhrases, vendor: vendorRule(publicRules.vendorNames),
    copyCue: cues.length ? new RegExp(`\\b(${cues.join('|')})\\b`, 'i') : null,
    near: (denylist.nearCompetitor || []).filter(Boolean).map((re) => new RegExp(re, 'gi')),
    patterns: [...rx(publicRules.patterns, 'public'), ...rx(denylist.patterns, 'private')],
    markers: rx(denylist.markers, 'marker'),
    allow,
    hasPrivate: !!(denylist.terms?.length),
  };
}

function vendorRule(v) {
  if (!v || !v.paths?.length) return null;
  const words = (v.routingCues || []).map((w) => esc(w.trim()).replace(/\s+/g, '\\s+')).filter(Boolean);
  return {
    paths: v.paths, notPaths: v.notPaths || [], categories: new Set(v.categories || ['supplier']),
    cue: words.length ? new RegExp(`(?<![A-Za-z])(${words.join('|')})(?![A-Za-z])`, 'i') : null,
  };
}
const vendorPath = (rules, p) => !!rules.vendor && matchesAny(p, rules.vendor.paths) && !matchesAny(p, rules.vendor.notPaths);

export const PROSE_RE = /\.(md|mdx|markdown|txt|rst)$/i;
const NEAR_CHARS = 40;

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.[A-Za-z]{2,}/g;
const PHONE_RE = /(?<![\w.])\+?\(?\d{1,3}\)?[\s.-]?\(?\d{3}\)?[\s.-]\d{3}[\s.-]\d{4}(?![\w.])/g;
const LONG_ID_RE = /(?<![\w.:/-])\d{15,}(?![\w.])/g;

function tokens(line) {
  const plain = line.split(/[^A-Za-z0-9]+/).filter(Boolean);
  const camel = camelSplit(line).split(/[^A-Za-z0-9]+/).filter(Boolean);
  return [plain, camel];
}
/** Per token sequence of tokens(): the separator text before each token ('' for the first and for a camel split). */
function gapsBefore(line) {
  const parts = line.split(/([^A-Za-z0-9]+)/);
  const plain = []; const camel = [];
  for (let j = 0; j < parts.length; j += 2) {
    if (!parts[j]) continue;
    const gap = plain.length ? parts[j - 1] || '' : '';
    plain.push(gap);
    camelSplit(parts[j]).split(' ').filter(Boolean).forEach((_, x) => camel.push(x === 0 ? gap : ''));
  }
  return [plain, camel];
}

/**
 * Scan one text. `path` decides marker exceptions; `kinds` limits what runs (commit messages and binary metadata
 * skip private-module markers: a marker is about code, not about prose).
 */
export function scanText(text, rules, { path = '', binary = false, prose = PROSE_RE.test(path), proximity = true, kinds = { terms: true, patterns: true, markers: true, emails: true, phones: true, ids: true } } = {}) {
  const out = [];
  const lines = String(text).split(/\r?\n/);
  let cue = false;
  const vendorOk = vendorPath(rules, path);
  const routingNear = (n) => !!rules.vendor?.cue && [lines[n - 1], lines[n], lines[n + 1]].some((l) => l && rules.vendor.cue.test(l));
  const hit = (line, rule, category, match) => {
    if (category === 'competitor' && prose && !cue) return;
    if (vendorOk && rules.vendor.categories.has(category)) {
      if (!routingNear(line - 1)) return;
      out.push({ path, line, rule: 'vendor-near-routing-word', category, match });
      return;
    }
    out.push({ path, line, rule, category, match });
  };
  for (let n = 0; n < lines.length; n++) {
    const line = lines[n];
    if (!line) continue;
    const ln = n + 1;
    cue = !!rules.copyCue && rules.copyCue.test(line);
    if (proximity && kinds.terms) {
      for (const m of (rules.near || []).flatMap((re) => [...line.matchAll(re)])) {
        const win = line.slice(Math.max(0, m.index - NEAR_CHARS), m.index + m[0].length + NEAR_CHARS);
        if (scanText(win, rules, { path, binary, prose: false, proximity: false, kinds: { terms: true } }).some((f) => f.category === 'competitor')) {
          out.push({ path, line: ln, rule: 'near-competitor', category: 'copying', match: m[0] });
          break;
        }
      }
    }
    if (kinds.terms) {
      let tl = line;
      for (const re of rules.allowPhrases || []) tl = tl.replace(re, ' ');
      const sqLine = squash(tl);
      const split = camelSplit(tl);
      for (const t of rules.terms) {
        if (binary && t.sq.length < 5) continue;
        if (t.mode === 'squash') { if (sqLine.includes(t.sq)) hit(ln, 'term', t.category, t.text); continue; }
        t.re.lastIndex = 0; const a = t.re.test(tl); t.re.lastIndex = 0;
        if (a || t.re.test(split)) hit(ln, 'term', t.category, t.text);
        t.re.lastIndex = 0;
      }
      const H = rules.hashed;
      if (H.word.size || H.squash.size || H.cs.size) {
        const seqs = tokens(tl); const seps = gapsBefore(tl);
        for (let q = 0; q < seqs.length; q++) {
          const seq = seqs[q]; const sep = seps[q].length === seq.length ? seps[q] : null;
          for (let i = 0; i < seq.length; i++) {
            let acc = ''; let accCs = ''; let gaps = 0; let marks = '';
            for (let k = 0; k < 5 && i + k < seq.length; k++) {
              acc += seq[i + k].toLowerCase(); accCs += seq[i + k];
              if (k > 0) {
                const g = sep ? sep[i + k] : ' ';
                if (/\s/.test(g)) gaps++;
                marks += g.replace(/[\s._-]/g, '');
              }
              const h = sha(H.salt, acc);
              if (binary && acc.length < 5) continue;
              const fits = (e) => e.n == null || (k + 1 <= e.n && k + 1 >= e.n - e.w && gaps <= e.w && [...marks].every((c) => e.p.includes(c)));
              for (const e of [...(H.word.get(h) || []), ...(H.squash.get(h) || []), ...(H.cs.get(sha(H.salt, accCs)) || [])]) {
                if (fits(e)) hit(ln, 'term', e.category, '[hashed]');
              }
            }
          }
        }
      }
    }
    if (kinds.patterns) {
      for (const p of rules.patterns) {
        if (matchesAny(path, p.exceptPaths)) continue;
        p.re.lastIndex = 0;
        const m = p.re.exec(line);
        if (m) hit(ln, p.id, p.category, m[0]);
      }
    }
    if (kinds.markers) {
      for (const p of rules.markers) {
        if (matchesAny(path, p.exceptPaths)) continue;
        p.re.lastIndex = 0;
        const m = p.re.exec(line);
        if (m) hit(ln, p.id, p.category, m[0]);
      }
    }
    if (kinds.emails) {
      for (const m of line.matchAll(EMAIL_RE)) {
        const e = m[0].toLowerCase();
        const dom = e.slice(e.indexOf('@') + 1);
        if (rules.allow.emails.has(e) || rules.allow.emailDomains.has(dom)) continue;
        hit(ln, 'email', 'email', m[0]);
      }
    }
    if (kinds.phones) {
      for (const m of line.matchAll(PHONE_RE)) {
        const d = m[0].replace(/\D/g, '');
        if (/^\d{3}5550[01]\d{2}$/.test(d.replace(/^1(?=\d{10}$)/, ''))) continue;
        if (rules.allow.phones.has(d) || rules.allow.phones.has(`1${d}`)) continue;
        hit(ln, 'phone', 'phone', m[0]);
      }
      if (rules.phones.size) {
        for (const m of line.matchAll(/\+?\d[\d\s().-]{8,18}\d/g)) {
          let d = m[0].replace(/\D/g, '');
          if (d.length === 10) d = `1${d}`;
          const key = rules.phoneHashed ? sha(rules.hashed.salt, d) : d;
          if (rules.phones.has(key)) hit(ln, 'phone', 'phone', m[0]);
        }
      }
    }
    if (kinds.ids) {
      for (const m of line.matchAll(LONG_ID_RE)) { if (!rules.allow.ids?.has(m[0])) hit(ln, 'long-id', 'account-id', m[0]); }
    }
  }
  return out;
}

const MEDIA_PERSON_KEYS = /\b(Author|Artist|XPAuthor|OwnerName|LastModifiedBy|dc:creator|By-line|Copyright|Rights)\b\s*[:=>"]+\s*([^<\n"]{1,120})/gi;
const GPS_RE = /\bGPS(Latitude|Longitude|Position)\b/;

export function isBinary(buf) {
  const n = Math.min(buf.length, 8000);
  for (let i = 0; i < n; i++) if (buf[i] === 0) return true;
  return false;
}

/** Printable runs (>= 4 chars) of a buffer, as `strings` would print them. */
export function printableStrings(buf, min = 4) {
  const out = []; let cur = '';
  const cap = Math.min(buf.length, 32 * 1024 * 1024);
  for (let i = 0; i < cap; i++) {
    const c = buf[i];
    if (c >= 0x20 && c < 0x7f) cur += String.fromCharCode(c);
    else { if (cur.length >= min) out.push(cur); cur = ''; }
  }
  if (cur.length >= min) out.push(cur);
  return out;
}

/** PNG tEXt / zTXt / iTXt chunks as `key: value` lines. */
export function pngText(buf) {
  const out = [];
  if (buf.length < 8 || buf.readUInt32BE(0) !== 0x89504e47) return out;
  let o = 8;
  while (o + 8 <= buf.length) {
    const len = buf.readUInt32BE(o); const type = buf.toString('latin1', o + 4, o + 8);
    const data = buf.subarray(o + 8, o + 8 + len);
    try {
      if (type === 'tEXt') { const z = data.indexOf(0); out.push(`${data.toString('latin1', 0, z)}: ${data.toString('latin1', z + 1)}`); }
      if (type === 'zTXt') { const z = data.indexOf(0); out.push(`${data.toString('latin1', 0, z)}: ${zlib.inflateSync(data.subarray(z + 2)).toString('latin1')}`); }
      if (type === 'iTXt') {
        const z = data.indexOf(0); const key = data.toString('latin1', 0, z);
        const comp = data[z + 1]; let p = z + 3;
        p = data.indexOf(0, p) + 1; p = data.indexOf(0, p) + 1;
        const body = data.subarray(p);
        out.push(`${key}: ${(comp ? zlib.inflateSync(body) : body).toString('utf8')}`);
      }
      if (type === 'eXIf') out.push(...printableStrings(data));
    } catch { out.push(`${type}: <unreadable chunk>`); }
    o += 12 + len;
    if (type === 'IEND') break;
  }
  return out;
}

/** Text inside a PDF's compressed streams (document info and XMP often live there). */
export function pdfStreams(buf) {
  const out = [];
  const s = buf.toString('latin1');
  if (!s.startsWith('%PDF')) return out;
  const re = /stream\r?\n/g; let m; let count = 0;
  while ((m = re.exec(s)) && count < 2000) {
    count++;
    const start = m.index + m[0].length; const end = s.indexOf('endstream', start);
    if (end < 0) break;
    try { out.push(...printableStrings(zlib.inflateSync(buf.subarray(start, end)))); } catch {  }
  }
  return out;
}

/** Every readable string in a binary, plus structured metadata findings (GPS, personal author fields). */
export function binaryText(buf, extra = []) {
  const lines = [...printableStrings(buf), ...pngText(buf), ...pdfStreams(buf), ...extra];
  const meta = [];
  const joined = lines.join('\n');
  if (GPS_RE.test(joined)) meta.push({ rule: 'media-gps', category: 'media-metadata', match: 'GPS' });
  for (const m of joined.matchAll(MEDIA_PERSON_KEYS)) {
    const v = m[2].trim();
    if (!v || /^(hermoso|\(c\)\s*hermoso|copyright\s+\d{4}\s+hermoso|©\s*\d{0,4}\s*hermoso|null|none|-)$/i.test(v)) continue;
    meta.push({ rule: 'media-person-field', category: 'media-metadata', match: `${m[1]}=${v}` });
  }
  return { text: joined, meta };
}

export const ALLOWED_NAMES = new Set(['hermoso-dev', 'github-actions[bot]']);
export function identityOk(name, email) {
  const e = String(email || '').toLowerCase();
  if (!ALLOWED_NAMES.has(String(name || ''))) return false;
  return /@hermoso\.ai$/.test(e) || e === 'hermoso-dev@users.noreply.github.com' || e === '41898282+github-actions[bot]@users.noreply.github.com';
}

const hashTerms = (salt, list) => (list || []).flatMap((t) => {
  const sq = squash(t.term); if (!sq) return [];
  const mode = t.mode || (sq.length >= 7 ? 'squash' : 'word');
  const n = String(t.term).split(/[^A-Za-z0-9]+/).filter(Boolean).length || 1;
  const w = Math.max(0, String(t.term).trim().split(/\s+/).filter((x) => /[A-Za-z0-9]/.test(x)).length - 1);
  const p = [...new Set(String(t.term).replace(/[A-Za-z0-9\s._-]/g, ''))].sort().join('');
  return [{ h: sha(salt, t.caseSensitive ? t.term.replace(/[^A-Za-z0-9]/g, '') : sq), category: t.category, mode, n, w, p, ...(t.caseSensitive ? { caseSensitive: true } : {}) }];
});
export function exportForCi(denylist) {
  const salt = crypto.randomBytes(16).toString('hex');
  const canary = `canary${crypto.randomBytes(6).toString('hex')}`;
  const terms = [{ h: sha(salt, canary), category: 'canary', mode: 'squash' }, ...hashTerms(salt, denylist.terms)];
  const phones = (denylist.phones || []).map((p) => { let d = String(p).replace(/\D/g, ''); if (d.length === 10) d = `1${d}`; return sha(salt, d); });
  const scopes = Object.fromEntries(Object.entries(denylist.packageGuard?.scopes || {})
    .map(([name, s]) => [name, { terms: hashTerms(salt, s.terms), patterns: s.patterns || [] }]));
  return {
    version: 1, ci: true, salt, canary, terms, phones, patterns: denylist.patterns || [], markers: denylist.markers || [], allow: denylist.allow || {},
    copyCues: denylist.copyCues || [], nearCompetitor: denylist.nearCompetitor || [], packageGuard: { scopes },
  };
}

/**
 * The CI export as the secret holds it: `gz:` + base64(gzip(JSON)). GitHub refuses a secret over 48 KB, and the plain
 * base64 export outgrew that (2026-12-07); gzip brings it to roughly a third.
 */
export function encodeCiExport(exported) {
  return `gz:${zlib.gzipSync(Buffer.from(JSON.stringify(exported), 'utf8'), { level: 9 }).toString('base64')}`;
}

/** Reads a CI export: `gz:` + base64(gzip(JSON)), the older plain base64(JSON), or the JSON itself. */
export function decodeCiExport(raw) {
  const s = String(raw).trim();
  if (s.startsWith('gz:')) return JSON.parse(zlib.gunzipSync(Buffer.from(s.slice(3), 'base64')).toString('utf8'));
  if (s.startsWith('{')) return JSON.parse(s);
  return JSON.parse(Buffer.from(s, 'base64').toString('utf8'));
}

/**
 * The private denylist, wherever this machine or CI keeps it: `envVar` (a CI export, see decodeCiExport; the
 * HERMOSO_SCRUB_DENYLIST secret in CI), else `file`, $HERMOSO_SCRUB_DENYLIST_FILE or ~/.hermoso-oss/denylist.json.
 * `envOnly` reads the variable alone. Returns null when there is none. Throws when one exists but cannot be read, or sits inside `root`.
 */
export function loadDenylist({ root, file, envVar = 'HERMOSO_SCRUB_DENYLIST', envOnly = false, env = process.env } = {}) {
  const raw = envVar ? env[envVar] : '';
  if (raw) {
    try { return decodeCiExport(raw); } catch (e) { throw new Error(`${envVar} is not a CI export (gz: + base64 gzip JSON, base64 JSON, or JSON) (${e.message})`); }
  }
  if (envOnly) return null;
  const f = file || env.HERMOSO_SCRUB_DENYLIST_FILE || nodePath.join(os.homedir(), '.hermoso-oss', 'denylist.json');
  if (root) {
    const rel = nodePath.relative(root, nodePath.resolve(f));
    if (!rel.startsWith('..') && !nodePath.isAbsolute(rel)) throw new Error('the private denylist must live OUTSIDE the repository');
  }
  try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch (e) { if (e.code === 'ENOENT') return null; throw new Error(`denylist unreadable: ${e.message}`); }
}

/** The denylist with one package-guard scope's extra terms and patterns merged in. Throws if the scope is missing. */
export function withScope(denylist, scope) {
  if (!scope) return denylist;
  const s = denylist.packageGuard?.scopes?.[scope];
  if (!s) throw new Error(`the private denylist has no package-guard scope "${scope}" (refresh it, or the CI export, from the maintainers' copy)`);
  return { ...denylist, terms: [...(denylist.terms || []), ...(s.terms || [])], patterns: [...(denylist.patterns || []), ...(s.patterns || [])] };
}

/**
 * The absurd control: before any real scan, prove the compiled rules catch what they claim to. A rule set that
 * cannot find a planted token makes every later "clean" meaningless, so this throws instead of returning.
 */
export function selfTest(publicRules, denylist) {
  const token = `zq${crypto.randomBytes(5).toString('hex')}plant`;
  const probe = compile(publicRules, { terms: [{ term: token, category: 'canary' }] });
  if (!scanText(`const x = "${token}";`, probe).some((f) => f.category === 'canary')) throw new Error('self-test: a planted term was not found');
  const rules = compile(publicRules, denylist);
  if (denylist.ci) {
    if (!scanText(`see ${denylist.canary} here`, rules).some((f) => f.category === 'canary')) throw new Error('self-test: the CI canary was not found');
  } else {
    const scoped = Object.values(denylist.packageGuard?.scopes || {}).flatMap((s) => s.terms || []);
    for (const t of [...(denylist.terms || []), ...scoped]) {
      const sample = t.mode === 'word' ? ` ${t.term} ` : t.term;
      if (!scanText(sample, compile(publicRules, { terms: [t] }), { kinds: { terms: true } }).length) throw new Error(`self-test: a denylist term does not match itself (category ${t.category})`);
    }
  }
  for (const s of Object.values(denylist.packageGuard?.scopes || {})) compile(publicRules, { patterns: s.patterns || [] });
  const email = ['someone', 'example-personal.io'].join('@');
  if (!scanText(email, rules).some((f) => f.rule === 'email')) throw new Error('self-test: email rule is inert');
  return true;
}

export const mask = (s) => { const t = String(s); return t.length <= 4 ? '*'.repeat(t.length) : `${t.slice(0, 2)}${'*'.repeat(Math.min(8, t.length - 4))}${t.slice(-2)}`; };
