export const OLD_AD_RESULT_HTML = String.raw`<div id="root"></div>
<style>
  :root { color-scheme: light dark; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  #root { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif; color: #16181c; }
  @media (prefers-color-scheme: dark) { #root { color: #ececf1; } }
  .card { width: 100%; border: 1px solid rgba(128,128,128,.28); border-radius: 14px; overflow: hidden; background: rgba(128,128,128,.05); }
  .media { display: flex; align-items: center; justify-content: center; background: transparent; }
  .media img, .media video { display: block; width: auto; height: auto; max-width: 100%; max-height: 520px; }
  .media[data-ar] { aspect-ratio: var(--ar); width: min(100%, calc(520px * (var(--ar)))); margin-inline: auto; }
  .media[data-ar] video, .media[data-ar] img { width: 100%; height: 100%; max-width: 100%; max-height: 100%; object-fit: contain; }
  .grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 4px; padding: 4px; background: transparent; }
  .grid img { width: 100%; height: auto; display: block; border-radius: 8px; }
  .meta { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 9px 12px; font-size: 12.5px; }
  .pill { border: 1px solid rgba(128,128,128,.35); border-radius: 999px; padding: 2px 9px; opacity: .85; }
  .dl { border: 1px solid rgba(128,128,128,.45); border-radius: 999px; padding: 2px 10px; font-size: 12px; font-weight: 600;
        text-decoration: none; color: inherit; opacity: .8; }
  .dl:hover { opacity: 1; background: rgba(128,128,128,.14); }
  .next { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; padding: 0 12px 10px; font-size: 12.5px; }
  .spacer { flex: 1; }
  .wordmark { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; opacity: .4; }
  .empty { padding: 18px 16px; font-size: 13px; opacity: .75; }
  .pending { display: flex; gap: 10px; align-items: flex-start; padding: 18px 16px; font-size: 13px; }
  .spin { flex: none; width: 15px; height: 15px; margin-top: 1px; border: 2px solid rgba(128,128,128,.35); border-top-color: currentColor; border-radius: 50%; animation: spin 1s linear infinite; }
  @keyframes spin { to { transform: rotate(360deg); } }
  .sub { display: block; margin-top: 4px; opacity: .6; font-size: 12px; }
  .bad { color: #c0392b; }
  @media (prefers-color-scheme: dark) { .bad { color: #ff8a80; } }
</style>
<script>
(function () {
  var root = document.getElementById('root');
  var postLinks = [];
  function postLinksFrom(r) {
    if (!r || typeof r !== 'object') return [];
    var okUrl = function (u) { return /^https:\/\/([a-z0-9-]+\.)*hermoso\.ai\/\?connect=[a-z_]{1,40}(&[A-Za-z0-9_=-]+)*$/.test(String(u || '')); };
    var q = [r, r.structuredContent, r.toolOutput, r.result], out = [];
    for (var i = 0; i < q.length; i++) {
      var ch = q[i] && q[i].connectPrompt && q[i].connectPrompt.channels;
      if (Array.isArray(ch)) { for (var j = 0; j < ch.length; j++) if (ch[j] && ch[j].label && okUrl(ch[j].url)) out.push({ label: String(ch[j].label), url: String(ch[j].url) }); }
      if (out.length) return out;
    }
    var blocks = Array.isArray(r.content) ? r.content : (r.result && Array.isArray(r.result.content) ? r.result.content : []);
    for (var b = 0; b < blocks.length && b < 8; b++) {
      var t = blocks[b] && blocks[b].text;
      if (typeof t !== 'string' || t.indexOf('?connect=') < 0) continue;
      var lines = t.split('\n');
      for (var n = 0; n < lines.length; n++) { var m = /^- (.+): (https:\/\/\S+)$/.exec(lines[n]); if (m && okUrl(m[2])) out.push({ label: m[1], url: m[2] }); }
    }
    return out;
  }
  var live = null;
  var polls = 0, timer = null, pollErr = '', missed = 0, timeouts = 0, busy = 0, backoff = 0, gone = false, lastJob = null;
  var POLL_MS = 5000, FIRST_MS = 1500, MAX_POLLS = 72, MAX_MISSES = 8;
  var POLL_TIMEOUT_MS = 8000, MAX_TIMEOUTS = 2;
  var THROTTLE_RE = /\b(429|503)\b|too many requests|rate.?limit|no available instance|temporarily unavailable|service unavailable/i;
  var MAX_BUSY = 4;
  var NOT_FOUND_RE = /no such job|no job with id|not[_ ]found/i;
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function arAttr(v) { return v.w > 0 && v.h > 0 ? ' data-ar style="--ar:' + v.w + '/' + v.h + '"' : ''; }
  var OWN_HOST_RE = /(^|\.)hermoso\.ai$/i;
  function isOwn(u) { var m = /^https:\/\/([^\/?#:]+)/i.exec(String(u || '')); return !!(m && OWN_HOST_RE.test(m[1])); }
  function ownSrc(u) { return !u ? '' : isOwn(u) ? u : 'https://app.hermoso.ai/api/img?url=' + encodeURIComponent(u); }
  function looksVideo(u) { return /\.(mp4|webm|mov|m4v)([?#]|$)/i.test(String(u || '')); }
  function urlOf(x) { return typeof x === 'string' ? x : ((x && (x.image || x.url || x.src)) || ''); }
  function picks(out, raw) {
    var lists = [raw.images, out.images, out.thumbnails, raw.thumbnails];
    for (var i = 0; i < lists.length; i++) {
      if (!Array.isArray(lists[i])) continue;
      var u = lists[i].map(urlOf).filter(Boolean);
      if (u.length) return u;
    }
    return null;
  }
  function collapse() {
    try { var api = window.openai; if (api && typeof api.notifyIntrinsicHeight === 'function') api.notifyIntrinsicHeight(0); } catch (e) {}
  }
  var CALL_IN_FLIGHT = { in_progress: 1, pending: 1, running: 1, queued: 1 };
  function inFlight() {
    try {
      var m = window.openai && window.openai.toolResponseMetadata;
      var st = m && typeof m.status === 'string' ? m.status : '';
      return st ? !!CALL_IN_FLIGHT[st] : false;
    } catch (e) { return false; }
  }
  function view() {
    var out = live || (window.openai && window.openai.toolOutput) || {};
    var raw = out.raw || (out.result && (out.result.data || out.result)) || {};
    var v = {};
    v.jobId = out.jobId || out.id || null;
    v.status = out.status || '';
    v.error = out.error || '';
    var firstOf = function (o) { var L = o && (o.thumbnails || o.images || o.slides || o.results); return (L && L.length && typeof L[0] === 'object') ? L[0] : null; };
    var f0 = firstOf(out) || firstOf(raw);
    v.model = out.model || raw.model || (f0 && f0.model) || '';
    v.slides = picks(out, raw);
    if (v.slides && v.slides.length === 1) { v.image = v.slides[0]; v.slides = null; }
    v.video = out.video || raw.video || null;
    v.image = v.image || out.image || raw.image || null;
    v.poster = out.poster || raw.poster || null;
    v.w = Number(out.deliveredWidth || raw.deliveredWidth) || 0;
    v.h = Number(out.deliveredHeight || raw.deliveredHeight) || 0;
    var any = out.url || raw.url || null;
    if (!v.video && !v.image && any) { if (looksVideo(any)) { v.video = any; } else { v.image = any; } }
    v.media = !!(v.slides || v.video || v.image);
    v.notFound = !v.media && (v.status === 'not_found' || gone);
    v.pending = !v.media && !v.error && !v.notFound && (!!out.stillRendering || v.status === 'queued' || v.status === 'running' || (!!v.jobId && v.status !== 'done' && v.status !== 'error'));
    v.throttled = v.pending && busy > 0 && THROTTLE_RE.test(pollErr);
    v.stalled = v.pending && pollErr !== 'nohost' && (polls >= MAX_POLLS || missed >= MAX_MISSES || timeouts >= MAX_TIMEOUTS || busy >= MAX_BUSY);
    return v;
  }
  function looksJob(d) {
    if (!d || typeof d !== 'object') return false;
    if (typeof d.status === 'string' && d.status) return true;
    if (typeof d.url === 'string' && d.url) return true;
    var rd = d.result && typeof d.result === 'object' ? d.result.data : null;
    if (rd && typeof rd === 'object' && rd !== d && rd !== d.result) return true;
    return !!(d.video || d.image || d.images || d.thumbnails || d.stillRendering || d.jobId);
  }
  function jobFrom(r) {
    if (!r || typeof r !== 'object') return null;
    var seen = [], q = [r], i = 0;
    while (i < q.length && i < 12) {
      var n = q[i++];
      if (!n || typeof n !== 'object' || seen.indexOf(n) !== -1) continue;
      seen.push(n);
      if (looksJob(n)) return n;
      var kids = [n.structuredContent, n.toolOutput, n.result, n.data, n.output];
      for (var k = 0; k < kids.length; k++) if (kids[k] && typeof kids[k] === 'object') q.push(kids[k]);
    }
    var texts = [];
    if (Array.isArray(r.content)) texts = texts.concat(r.content);
    if (r.result && Array.isArray(r.result.content)) texts = texts.concat(r.result.content);
    if (Array.isArray(r.toolResult && r.toolResult.content)) texts = texts.concat(r.toolResult.content);
    for (var c = 0; c < texts.length && c < 8; c++) {
      var b = texts[c];
      var body = b && typeof b === 'object' ? b.text : (typeof b === 'string' ? b : null);
      if (typeof body !== 'string') continue;
      var open = body.indexOf('{');
      while (open !== -1) {
        var depth = 0, str = null, esc2 = false, end = -1;
        for (var k = open; k < body.length; k++) {
          var ch = body.charAt(k);
          if (str) { if (esc2) { esc2 = false; } else if (ch === '\\') { esc2 = true; } else if (ch === str) { str = null; } continue; }
          if (ch === '"' || ch === "'") { str = ch; continue; }
          if (ch === '{') depth++;
          else if (ch === '}') { depth--; if (!depth) { end = k; break; } }
        }
        if (end === -1) break;
        try { var parsed = JSON.parse(body.slice(open, end + 1)); if (looksJob(parsed)) return parsed; } catch (e) {}
        open = body.indexOf('{', open + 1);
      }
    }
    return null;
  }
  function stop() { if (timer) { clearTimeout(timer); timer = null; } }
  function schedule() {
    if (timer || !view().pending || view().stalled) return;
    var wait = polls === 0 ? FIRST_MS : POLL_MS * Math.pow(2, Math.min(backoff, 3));
    timer = setTimeout(function () { timer = null; poll(); }, wait);
  }
  function poll() {
    var v = view();
    if (!v.jobId || !v.pending) return;
    var api = window.openai;
    if (!api || typeof api.callTool !== 'function') { pollErr = 'nohost'; render(); return; }
    polls++;
    var settled = false;
    var once = function (fn) { return function (x) { if (settled) return; settled = true; clearTimeout(guard); fn(x); render(); }; };
    var guard = setTimeout(function () { if (settled) return; settled = true; timeouts++; backoff++; pollErr = 'timeout'; render(); }, POLL_TIMEOUT_MS);
    api.callTool('get_job', { id: v.jobId }).then(once(function (r) {
      var d = jobFrom(r);
      var pl = postLinksFrom(r); if (pl.length) postLinks = pl;
      if (d && typeof d === 'object' && d.status === 'not_found') { gone = true; return; }
      if (d && typeof d.status === 'string' && d.status) { live = d; pollErr = ''; missed = 0; timeouts = 0; busy = 0; backoff = 0; }
      else if (d) { missed++; backoff++; pollErr = 'answer carried no status'; }
      else { missed++; backoff++; }
    })).catch(once(function (e) {
      var m = String((e && e.message) || e || 'poll failed');
      if (NOT_FOUND_RE.test(m)) { gone = true; return; }
      backoff++; pollErr = m;
      if (THROTTLE_RE.test(m)) busy++; else missed++;
    }));
  }
  function render() {
    var v = view();
    var pills = '';
    if (v.model) pills += '<span class="pill">' + esc(v.model) + '</span>';
    var dlUrl = v.video || v.image || (v.slides && v.slides.length ? v.slides[0] : '') || '';
    var dl = (v.slides && v.slides.length > 1)
      ? v.slides.map(function (u, i) { return '<a class="dl" href="' + esc(u) + '" download target="_blank" rel="noopener">' + (i === 0 ? 'Download ' : '') + (i + 1) + '</a>'; }).join('')
      : (dlUrl ? '<a class="dl" href="' + esc(dlUrl) + '" download target="_blank" rel="noopener">Download</a>' : '');
    var footer = '<div class="meta">' + pills + '<span class="spacer"></span>' + dl + '<span class="wordmark">Hermoso</span></div>';
    var body;
    if (v.slides) body = '<div class="grid">' + v.slides.map(function (u) { return '<img src="' + esc(ownSrc(u)) + '" alt="rendered image" loading="lazy">'; }).join('') + '</div>';
    else if (v.video && !isOwn(v.video)) body = '<div class="media"' + arAttr(v) + '>' + (v.poster ? '<img src="' + esc(ownSrc(v.poster)) + '" alt="video poster">' : '') + '</div><div class="empty"><a href="' + esc(v.video) + '" target="_blank" rel="noopener">Open the video</a></div>';
    else if (v.video) body = '<div class="media"' + arAttr(v) + '><video controls muted autoplay loop playsinline preload="metadata"' + (v.poster ? ' poster="' + esc(ownSrc(v.poster)) + '"' : '') + ' src="' + esc(v.video) + '"></video></div>';
    else if (v.image) body = '<div class="media"' + arAttr(v) + '><img src="' + esc(ownSrc(v.image)) + '" alt="generated ad"></div>';
    else if (v.notFound) body = '<div class="empty bad">' + (v.jobId ? 'Job ' + esc(v.jobId) + ' does not exist' : 'That job does not exist') + '. Nothing is rendering under that id — ask me to list your recent renders.</div>';
    else if (v.error || v.status === 'error') body = '<div class="empty bad">This render did not finish' + (v.error ? ': ' + esc(v.error) : '.') + '</div>';
    else if (v.stalled) {
      var why = busy >= MAX_BUSY ? 'The server was too busy to answer, so this card stopped checking'
        : polls >= MAX_POLLS ? 'This card checked for several minutes and stopped'
        : 'This card could not reach the job and stopped checking';
      body = '<div class="empty">' + esc(why) + '. Ask me to check on job ' + esc(v.jobId) + ' and the finished file will be posted here.</div>';
    }
    else if (v.pending) {
      var diag = ' (' + polls + ' checks'
        + (v.status ? ', status ' + esc(v.status) : ', no status yet')
        + (missed ? ', ' + missed + ' unreadable' : '')
        + (timeouts ? ', ' + timeouts + ' timed out' : '')
        + (busy ? ', ' + busy + ' busy' : '')
        + (pollErr && pollErr !== 'nohost' ? ', last: ' + esc(String(pollErr).slice(0, 60)) : '')
        + ')';
      var note = pollErr === 'nohost'
        ? 'This app cannot check on it from here. Ask me to check on it and the finished file will be posted here.'
        : v.throttled
          ? 'The server is busy right now, so this card is waiting longer between checks. Your render is unaffected.' + diag
          : 'Checking every few seconds; this card updates itself the moment it is ready.' + diag;
      body = '<div class="pending"><span class="spin"></span><span>Rendering' + (v.jobId ? ' — job ' + esc(v.jobId) : '') + '. Video renders take 1–3 minutes.<span class="sub">' + note + '</span></span></div>';
    }
    if (!body && inFlight()) {
      root.innerHTML = '<div class="card"><div class="pending"><span class="spin"></span><span>Working on it\u2026</span></div></div>';
      return;
    }
    if (!body) { root.innerHTML = ''; stop(); collapse(); return; }
    var _ol = postLinksFrom({ structuredContent: (window.openai && window.openai.toolOutput) || null }); if (_ol.length) postLinks = _ol;
    var nextRow = (!v.pending && !v.error && postLinks.length) ? '<div class="next"><span>Post this:</span>' + postLinks.map(function (l) { return '<a class="dl" href="' + esc(l.url) + '" target="_blank" rel="noopener">' + esc(l.label) + '</a>'; }).join('') + '</div>' : '';
    root.innerHTML = '<div class="card">' + body + footer + nextRow + '</div>';
    if (v.pending) { schedule(); } else { stop(); }
  }
  render();
  document.addEventListener('error', function (e) {
    var el = e && e.target;
    if (!el || (el.tagName !== 'IMG' && el.tagName !== 'VIDEO')) return;
    var band = el.closest ? el.closest('.media, .grid') : null;
    if (!band) return;
    band.outerHTML = '<div class="empty bad">This file is no longer available. Ask me to render it again.</div>';
  }, true);

  window.addEventListener('openai:set_globals', function () {
    var out = (window.openai && window.openai.toolOutput) || {};
    var id = out.jobId || out.id || null;
    if (id && id !== lastJob) { live = null; lastJob = id; polls = 0; missed = 0; timeouts = 0; busy = 0; backoff = 0; pollErr = ''; gone = false; }
    render();
  });
  document.addEventListener('click', function (e) {
    var a = e.target && e.target.closest ? e.target.closest('a.dl') : null;
    if (!a) return;
    var api = window.openai;
    if (api && typeof api.openExternal === 'function') {
      e.preventDefault();
      try { api.openExternal({ href: a.getAttribute('href') }); } catch (err) {}
    }
  });
})();
</script>`;

export const OLD_AD_SPY_HTML = String.raw`<div id="root"></div>
<style>
  :root { color-scheme: light dark; --ink: #16181c; --line: rgba(128,128,128,.28); --line-hi: rgba(128,128,128,.55); }
  @media (prefers-color-scheme: dark) { :root:not([data-theme="light"]) { --ink: #ececf1; } }
  :root[data-theme="dark"] { --ink: #ececf1; }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  #root { font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', sans-serif; color: var(--ink); }
  .head { display: flex; align-items: baseline; gap: 8px; padding: 2px 2px 9px; font-size: 12.5px; }
  .head .n { font-weight: 600; }
  .head .sub { opacity: .6; }
  .wait { display: flex; align-items: center; gap: 8px; padding: 10px 2px; font-size: 12.5px; opacity: .7; }
  .spin { width: 12px; height: 12px; border-radius: 50%; border: 2px solid rgba(128,128,128,.35); border-top-color: rgba(128,128,128,.9);
          animation: sp .8s linear infinite; }
  @keyframes sp { to { transform: rotate(360deg); } }
  .spacer { flex: 1; }
  .wordmark { font-size: 11px; font-weight: 700; letter-spacing: .08em; text-transform: uppercase; opacity: .4; }
  .grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(168px, 1fr)); gap: 10px; }
  .tile { display: flex; flex-direction: column; border: 1px solid var(--line); border-radius: 12px; overflow: hidden; background: rgba(128,128,128,.05); text-decoration: none; color: inherit; }
  .tile:hover { border-color: var(--line-hi); }
  .shot { position: relative; background: rgba(0,0,0,.85); }
  .shot img { width: 100%; aspect-ratio: 4 / 5; display: block; object-fit: contain; }
  .noshot { display: flex; align-items: center; justify-content: center; width: 100%; aspect-ratio: 4 / 5; font-size: 11px; opacity: .5; color: #ececf1; }
  .textad { display: flex; align-items: center; width: 100%; aspect-ratio: 4 / 5; padding: 14px 12px; color: #ececf1;
            background: linear-gradient(160deg, rgba(120,140,255,.10), rgba(0,0,0,.55)); }
  .textad span { font-size: 13px; line-height: 1.4; font-weight: 600; display: -webkit-box; -webkit-line-clamp: 6;
                 -webkit-box-orient: vertical; overflow: hidden; }
  .textad .kind { position: absolute; top: 8px; left: 8px; font-size: 9px; font-weight: 700; letter-spacing: .08em;
                  text-transform: uppercase; opacity: .55; }
  .play { position: absolute; left: 7px; bottom: 7px; display: flex; align-items: center; gap: 4px; padding: 2px 7px; border-radius: 999px; background: rgba(0,0,0,.66); color: #fff; font-size: 10.5px; font-weight: 600; letter-spacing: .04em; }
  .txt { display: flex; flex-direction: column; gap: 4px; padding: 8px 9px 9px; }
  .who { display: flex; align-items: baseline; gap: 6px; font-size: 12px; font-weight: 600; }
  .who .name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
  .plat { font-size: 9.5px; font-weight: 700; letter-spacing: .07em; text-transform: uppercase; opacity: .5; flex: none; }
  .copy { font-size: 11.5px; line-height: 1.35; opacity: .8; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
  .foot { display: flex; align-items: center; flex-wrap: wrap; gap: 5px; font-size: 10.5px; }
  .cta { border: 1px solid rgba(128,128,128,.4); border-radius: 999px; padding: 1px 7px; opacity: .85; }
  .dates { opacity: .5; }
  .more { padding: 8px 2px 2px; font-size: 11.5px; opacity: .55; }
</style>
<script>
(function () {
  var root = document.getElementById('root');
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return '&#' + c.charCodeAt(0) + ';'; }); }
  function collapse() { setHeight(0); }
  function setHeight(px) {
    try { var a = window.openai; if (a && typeof a.notifyIntrinsicHeight === 'function') a.notifyIntrinsicHeight(px); } catch (e) {}
  }
  function sized() {
    var h = 0;
    try { h = Math.ceil(document.documentElement.scrollHeight || 0); } catch (e) {}
    if (h > 0) setHeight(h);
  }
  function data() {
    var meta = (window.openai && window.openai.toolResponseMetadata) || {};
    var out = (window.openai && window.openai.toolOutput) || {};
    var d = (meta && meta.hermosoCards) || out.hermosoCards || null;
    return d && Array.isArray(d.cards) ? d : null;
  }
  function proxied(base, u) {
    if (!u || !/^https?:\/\//i.test(u)) return '';
    if (!base) return u;
    var origin = base.split('/api/img')[0];
    if (u.indexOf(origin) === 0) return u;
    return base + encodeURIComponent(u);
  }
  var AD_SPY_ORGANIC = { tiktok: 1, instagram: 1, youtube: 1, threads: 1, reddit: 1 };
  function tile(base, c) {
    var thumb = proxied(base, c.thumb);
    var shot = thumb
      ? '<img src="' + esc(thumb) + '" loading="lazy" alt="">'
      : (c.body
        ? '<div class="textad"><span class="kind">' + (AD_SPY_ORGANIC[String(c.platform || '').toLowerCase()] ? 'Post' : 'Text ad') + '</span><span>' + esc(c.body) + '</span></div>'
        : '<div class="noshot">no creative</div>');
    if (c.video) shot += '<span class="play">&#9654; VIDEO</span>';
    var bits = '';
    if (c.cta) bits += '<span class="cta">' + esc(c.cta) + '</span>';
    if (c.dates) bits += '<span class="dates">' + esc(c.dates) + '</span>';
    var head = (c.advertiser ? '<span class="name">' + esc(c.advertiser) + '</span>' : '')
      + (c.platform ? '<span class="plat">' + esc(c.platform) + '</span>' : '');
    var inner = '<div class="shot">' + shot + '</div><div class="txt"><div class="who">' + head + '</div>'
      + (c.body ? '<div class="copy">' + esc(c.body) + '</div>' : '')
      + (bits ? '<div class="foot">' + bits + '</div>' : '') + '</div>';
    return c.link
      ? '<a class="tile" href="' + esc(c.link) + '" target="_blank" rel="noopener noreferrer">' + inner + '</a>'
      : '<div class="tile">' + inner + '</div>';
  }
  function theme() {
    var t = window.openai && window.openai.theme;
    if (t === 'light' || t === 'dark') document.documentElement.setAttribute('data-theme', t);
  }
  var IN_FLIGHT = { in_progress: 1, pending: 1, running: 1, queued: 1 };
  function callStatus() {
    var m = window.openai && window.openai.toolResponseMetadata;
    return m && typeof m.status === 'string' ? m.status : '';
  }
  function answered() {
    var a = window.openai;
    if (!a) return false;
    var st = callStatus();
    if (st) return !IN_FLIGHT[st];
    return a.toolOutput != null;
  }
  function render() {
    theme();
    var d = data();
    if (!d || !d.cards.length) {
      if (!answered()) { root.innerHTML = '<div class="wait"><span class="spin"></span>Searching ad libraries\u2026</div>'; sized(); return; }
      root.innerHTML = ''; collapse(); return;
    }
    var base = d.proxyBase || '';
    var label = d.label || 'result';
    var n = d.found != null ? d.found : d.cards.length;
    var head = '<div class="head"><span class="n">' + esc(d.cards.length) + ' ' + esc(label) + '</span>'
      + (n > d.cards.length ? '<span class="sub">of ' + esc(n) + ' found</span>' : '')
      + '<span class="spacer"></span><span class="wordmark">Hermoso</span></div>';
    root.innerHTML = head + '<div class="grid">' + d.cards.map(function (c) { return tile(base, c); }).join('') + '</div>';
    sized();
  }
  render();
  window.addEventListener('openai:set_globals', render);
})();
</script>`;
