(function () {
  var $ = function (s) { return document.querySelector(s); };
  var state = { slug: null, previewUrl: null, file: null, busy: false };

  function api(path, body) {
    return fetch(path, body ? { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) } : {})
      .then(function (r) { return r.json().then(function (j) { if (!r.ok) throw new Error(j.error || ('Error ' + r.status)); return j; }); });
  }
  function el(tag, cls, text) { var e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function scroll() { var l = $('#log'); l.scrollTop = l.scrollHeight; }
  function bubble(role, text) { $('#intro').hidden = true; var b = el('div', 'msg ' + role); b.appendChild(el('p', null, text)); $('#log').appendChild(b); scroll(); return b; }
  function step(text, cls) { var s = el('div', 'step ' + (cls || ''), text); $('#log').appendChild(s); scroll(); return s; }

  function setProject(slug, previewUrl) {
    state.slug = slug; state.previewUrl = previewUrl;
    $('#project-name').textContent = slug;
    $('#url').textContent = previewUrl; $('#open').href = previewUrl; $('#open').hidden = false;
    $('#undo').disabled = false; $('#open-deploy').disabled = false;
    try { history.replaceState(null, '', '#' + slug); } catch (_) {}
  }
  function reload(version) { if (!state.previewUrl) return; $('#frame').src = state.previewUrl + '?v=' + (version || Date.now()); $('#empty').hidden = true; }
  function refreshFiles() {
    if (!state.slug) return;
    api('/api/projects/' + state.slug).then(function (p) {
      var ul = $('#files'); ul.innerHTML = '';
      p.files.forEach(function (f) { var li = el('li'); var b = el('button', state.file === f.path ? 'on' : '', f.path); b.type = 'button'; b.onclick = function () { openFile(f.path); }; li.appendChild(b); ul.appendChild(li); });
    });
  }
  function openFile(p) {
    state.file = p; $('#file-name').textContent = p;
    api('/api/projects/' + state.slug + '/file?path=' + encodeURIComponent(p)).then(function (f) {
      $('#file-body').value = f.binary ? '(binary file, ' + f.bytes + ' bytes)' : f.content; $('#file-body').readOnly = !!f.binary; $('#save').disabled = !!f.binary; refreshFiles();
    });
  }

  var LABEL = { create: 'Created', write: 'Rewrote', edit: 'Edited', delete: 'Deleted' };
  function onEvent(e, ctx) {
    if (e.type === 'project') { setProject(e.slug, e.previewUrl); return; }
    if (e.type === 'message') { ctx.thinking.textContent = e.text; return; }
    if (e.type === 'file') { step(LABEL[e.action] + ' ' + e.path + (e.action === 'edit' && e.added != null ? '  +' + e.added + ' −' + e.removed : ''), 'file'); return; }
    if (e.type === 'check') {
      if (e.status === 'running') { ctx.check = step('Checking the site…', 'check'); return; }
      var s = ctx.check || step('', 'check'); ctx.check = null;
      s.textContent = e.status === 'passed' ? 'Check passed' : 'Check found problems, fixing';
      s.className = 'step check ' + e.status; s.title = e.report || '';
      if (e.version) reload(e.version);
      return;
    }
    if (e.type === 'http') { step(e.method + ' ' + e.path + ' → ' + e.status, 'http ' + (e.status >= 500 ? 'failed' : '')); return; }
    if (e.type === 'done') {
      ctx.thinking.remove();
      var m = bubble('agent', e.reply);
      if (!e.ok) m.appendChild(el('p', 'warn', 'The check still reports problems. Ask me to fix them.'));
      reload(e.version); refreshFiles(); return;
    }
    if (e.type === 'error') { ctx.thinking.remove(); bubble('agent error', e.error); }
  }

  function send(message) {
    if (state.busy || !message.trim()) return;
    state.busy = true; $('#send').disabled = true; $('#send').textContent = 'Working…';
    bubble('user', message);
    var ctx = { thinking: step('Thinking…', 'thinking'), check: null };
    var body = { message: message, slug: state.slug || undefined, kind: state.slug ? undefined : ($('#kind').value || undefined) };
    fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(function (r) {
      if (!r.ok) return r.json().then(function (j) { throw new Error(j.error || ('Error ' + r.status)); });
      var reader = r.body.getReader(), dec = new TextDecoder(), buf = '';
      function pump() {
        return reader.read().then(function (x) {
          if (x.done) return;
          buf += dec.decode(x.value, { stream: true });
          var parts = buf.split('\n\n'); buf = parts.pop();
          parts.forEach(function (p) { var line = p.replace(/^data: /, ''); try { onEvent(JSON.parse(line), ctx); } catch (_) {} });
          return pump();
        });
      }
      return pump();
    }).catch(function (err) { if (ctx.thinking.parentNode) ctx.thinking.remove(); bubble('agent error', err.message); })
      .then(function () { state.busy = false; $('#send').disabled = false; $('#send').textContent = 'Send'; $('#kind').closest('label').hidden = !!state.slug; $('#template').hidden = !!state.slug; });
  }

  $('#composer').addEventListener('submit', function (e) { e.preventDefault(); var t = $('#message'); send(t.value); t.value = ''; });
  $('#message').addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('#composer').requestSubmit(); } });
  document.querySelectorAll('.example').forEach(function (b) { b.addEventListener('click', function () { $('#message').value = b.textContent; $('#message').focus(); }); });
  $('#template').addEventListener('click', function () {
    var msg = $('#message').value; if (!msg.trim()) { $('#message').focus(); return; }
    api('/api/projects/template', { prompt: msg, kind: $('#kind').value || 'landing' }).then(function (p) {
      bubble('user', msg); bubble('agent', 'Started from a template. Ask for any change and I will write it.');
      setProject(p.slug, p.previewUrl); reload(p.version); refreshFiles();
      $('#kind').closest('label').hidden = true; $('#template').hidden = true; $('#message').value = '';
    }).catch(function (err) { bubble('agent error', err.message); });
  });
  $('#undo').addEventListener('click', function () { api('/api/undo', { slug: state.slug }).then(function (p) { step('Undid the last change', 'file'); reload(p.version); refreshFiles(); }).catch(function (err) { step(err.message, 'failed'); }); });
  $('#save').addEventListener('click', function () {
    api('/api/projects/' + state.slug + '/file', { path: state.file, content: $('#file-body').value }).then(function (r) { step('Saved ' + state.file + (r.ok ? '' : ' (check found problems)'), 'file'); reload(r.version); });
  });
  document.querySelectorAll('[role=tab]').forEach(function (t) {
    t.addEventListener('click', function () {
      document.querySelectorAll('[role=tab]').forEach(function (x) { x.setAttribute('aria-selected', String(x === t)); });
      $('#panel-preview').hidden = t.dataset.tab !== 'preview'; $('#panel-code').hidden = t.dataset.tab !== 'code';
      if (t.dataset.tab === 'code') { refreshFiles(); if (!state.file && state.slug) openFile('index.html'); }
    });
  });

  api('/api/targets').then(function (t) {
    if (!t.agent) $('#agent-note').textContent = (t.noModel || 'Add your model key in Settings.') + ' "Template only" works without one.';
    var fs = $('#targets'); fs.innerHTML = '<legend>Where</legend>';
    Object.keys(t.targets).forEach(function (k) {
      var x = t.targets[k];
      var wrap = el('label', 'target'); var input = el('input'); input.type = 'radio'; input.name = 'target'; input.value = k; input.checked = k === t.default;
      var text = el('span'); text.appendChild(el('strong', null, x.label + (x.default ? ' (recommended)' : ''))); text.appendChild(el('small', null, x.what + (x.ready ? '' : ' Needs ' + x.missing.join(', ') + '.')));
      wrap.appendChild(input); wrap.appendChild(text); fs.appendChild(wrap);
    });
  });
  function showSettings() {
    api('/api/settings').then(function (st) {
      if (st.provider) $('#set-provider').value = st.provider;
      $('#set-model').value = st.model || ''; $('#set-key').value = '';
      $('#set-result').textContent = st.hasKey ? 'Using your ' + st.provider + ' key' + (st.source === 'env' ? ' from the environment.' : '.') : 'No key yet.';
      $('#settings').showModal();
    }).catch(function (err) { bubble('agent error', err.message); });
  }
  $('#open-settings').addEventListener('click', showSettings);
  $('#set-save').addEventListener('click', function () {
    api('/api/settings', { provider: $('#set-provider').value, apiKey: $('#set-key').value, model: $('#set-model').value })
      .then(function (st) { $('#set-result').textContent = 'Saved. The builder now uses your ' + st.provider + ' key.'; $('#agent-note').textContent = ''; })
      .catch(function (err) { $('#set-result').textContent = err.message; });
  });
  $('#open-deploy').addEventListener('click', function () { $('#result').textContent = ''; $('#deploy').showModal(); });
  $('#deploy-go').addEventListener('click', function () {
    var t = document.querySelector('input[name=target]:checked'); var btn = $('#deploy-go'); btn.disabled = true; btn.textContent = 'Deploying…';
    api('/api/deploy', { slug: state.slug, target: t ? t.value : undefined, domain: $('#domain').value }).then(function (r) {
      var out = $('#result'); out.textContent = '';
      if (r.url) { out.appendChild(document.createTextNode('Live at ')); var a = el('a', null, r.url); a.href = r.url; a.target = '_blank'; a.rel = 'noopener'; out.appendChild(a); }
      else if (r.dir) out.textContent = 'Project written to ' + r.dir + '.';
      (r.warnings || []).forEach(function (w) { out.appendChild(el('p', null, w)); });
    }).catch(function (err) { $('#result').textContent = err.message; }).then(function () { btn.disabled = false; btn.textContent = 'Deploy'; });
  });

  var start = location.hash.slice(1);
  if (/^[a-z0-9-]{3,40}$/.test(start)) api('/api/projects/' + start).then(function (p) {
    setProject(p.slug, p.previewUrl); reload(p.version); refreshFiles();
    $('#kind').closest('label').hidden = true; $('#template').hidden = true;
    if (!p.history.length) bubble('agent', 'Reopened ' + p.slug + '. Ask for any change.');
    p.history.forEach(function (h) { bubble(h.role === 'user' ? 'user' : 'agent', h.text); });
  }).catch(function () {});
})();
