
const esc = (s) => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
const HEX = /^#[0-9a-f]{6}$/i;
const lum = (hex) => { const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4)); return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]; };
export const contrast = (a, b) => { const [x, y] = [lum(a), lum(b)].sort((m, n) => n - m); return (x + 0.05) / (y + 0.05); };

/** The palette with every colour valid and readable: text ≥ 4.5:1 on the background, button text chosen for the accent. */
export function safePalette(p = {}) {
  let background = HEX.test(p.background || '') ? p.background : '#fafafa';
  let text = HEX.test(p.text || '') ? p.text : '#111111';
  if (contrast(text, background) < 4.5) { background = '#fafafa'; text = '#111111'; }
  let accent = HEX.test(p.accent || '') ? p.accent : '#2563eb';
  if (contrast(accent, background) < 2) accent = lum(background) > 0.5 ? '#1f2937' : '#e5e7eb';
  const onAccent = contrast('#ffffff', accent) >= contrast('#111111', accent) ? '#ffffff' : '#111111';
  const dark = lum(background) < 0.2;
  return { background, text, accent, onAccent, muted: dark ? '#a3a3a3' : '#525252', surface: dark ? '#1a1a1a' : '#ffffff', line: dark ? '#2e2e2e' : '#e5e5e5' };
}
const FONTS = {
  sans: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
  serif: 'ui-serif, Georgia, Cambria, "Times New Roman", serif',
  rounded: 'ui-rounded, "SF Pro Rounded", system-ui, -apple-system, "Segoe UI", sans-serif',
  mono: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
};

export function styles(spec) {
  const c = safePalette(spec.palette);
  const font = FONTS[spec.font] || FONTS.sans;
  return `:root{--bg:${c.background};--text:${c.text};--muted:${c.muted};--accent:${c.accent};--on-accent:${c.onAccent};--surface:${c.surface};--line:${c.line};--radius:12px;--font:${font}}
*{box-sizing:border-box}html{-webkit-text-size-adjust:100%}body{margin:0;background:var(--bg);color:var(--text);font:17px/1.6 var(--font)}
img{max-width:100%;height:auto;display:block}a{color:inherit}
.wrap{max-width:1080px;margin:0 auto;padding:0 20px}
header.top{display:flex;align-items:center;justify-content:space-between;padding:18px 0}
.brand{font-weight:700;font-size:18px;text-decoration:none;letter-spacing:-.01em}
nav a{margin-left:18px;text-decoration:none;color:var(--muted);font-size:15px}nav a:hover{color:var(--text)}
.hero{display:grid;gap:40px;align-items:center;padding:56px 0 72px}
@media(min-width:900px){.hero.has-image{grid-template-columns:1.05fr .95fr}}
.hero h1{font-size:clamp(34px,5.4vw,58px);line-height:1.05;letter-spacing:-.025em;margin:0 0 18px}
.hero p.sub{font-size:clamp(18px,2.2vw,21px);color:var(--muted);margin:0 0 28px;max-width:36em}
.hero img{border-radius:var(--radius);border:1px solid var(--line);aspect-ratio:4/3;object-fit:cover;width:100%}
.btn{display:inline-block;background:var(--accent);color:var(--on-accent);border:0;border-radius:10px;padding:13px 22px;font:600 16px var(--font);text-decoration:none;cursor:pointer}
.btn:hover{filter:brightness(1.06)}.btn.ghost{background:transparent;color:var(--text);border:1px solid var(--line)}
section{padding:64px 0;border-top:1px solid var(--line)}
section h2{font-size:clamp(26px,3.4vw,36px);letter-spacing:-.02em;line-height:1.15;margin:0 0 12px}
section p.intro{color:var(--muted);margin:0 0 32px;max-width:40em}
.grid{display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(240px,1fr))}
.card{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:22px}
.card h3{margin:0 0 6px;font-size:18px}.card p{margin:0;color:var(--muted)}
.card .price{font-size:28px;font-weight:700;margin:6px 0 10px;color:var(--text)}
ol.steps{counter-reset:s;list-style:none;padding:0;margin:0;display:grid;gap:18px;grid-template-columns:repeat(auto-fit,minmax(220px,1fr))}
ol.steps li{counter-increment:s}ol.steps li::before{content:counter(s);display:inline-grid;place-items:center;width:30px;height:30px;border-radius:50%;background:var(--accent);color:var(--on-accent);font-weight:700;margin-bottom:10px}
details{border-bottom:1px solid var(--line);padding:14px 0}summary{cursor:pointer;font-weight:600}details p{color:var(--muted);margin:10px 0 0}
.signup{background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:32px;text-align:center}
form.inline{display:flex;flex-wrap:wrap;gap:10px;justify-content:center;margin-top:18px}
input[type=email],input[type=text],input[type=password]{font:inherit;padding:12px 14px;border-radius:10px;border:1px solid var(--line);background:var(--bg);color:var(--text);min-width:min(100%,280px)}
input:focus-visible,.btn:focus-visible,a:focus-visible{outline:3px solid var(--accent);outline-offset:2px}
footer{padding:36px 0 48px;color:var(--muted);font-size:14px;border-top:1px solid var(--line)}footer a{margin-right:14px}
.app{max-width:720px;margin:0 auto;padding:24px 20px 64px}.app .row{display:flex;gap:10px;flex-wrap:wrap}.app ul{list-style:none;padding:0}
.app li{display:flex;justify-content:space-between;gap:12px;align-items:center;background:var(--surface);border:1px solid var(--line);border-radius:10px;padding:12px 14px;margin:8px 0}
.err{color:#b42318}.muted{color:var(--muted)}
`;
}

const head = (spec, { title, description, path = '/', siteUrl = '', image = '' }) => {
  const canonical = siteUrl ? `${siteUrl.replace(/\/+$/, '')}${path}` : '';
  const absImage = image && siteUrl && image.startsWith('/') ? `${siteUrl.replace(/\/+$/, '')}${image}` : image;
  return `<!doctype html>
<html lang="${esc(spec.lang || 'en')}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>${esc(title)}</title>
<meta name="description" content="${esc(description)}">
${canonical ? `<link rel="canonical" href="${esc(canonical)}">\n` : ''}<meta property="og:title" content="${esc(title)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
${absImage ? `<meta property="og:image" content="${esc(absImage)}">\n` : ''}<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="/favicon.svg" type="image/svg+xml">
<link rel="stylesheet" href="/styles.css">
`;
};
const nav = (spec, { app = false } = {}) => `<header class="top wrap"><a class="brand" href="/">${esc(spec.name)}</a><nav>${(spec.sections || []).filter((s) => ['features', 'pricing', 'faq'].includes(s.type)).slice(0, 3).map((s) => `<a href="/#${esc(s.type)}">${esc(s.title)}</a>`).join('')}${app ? '<a href="/login">Sign in</a>' : ''}</nav></header>`;
const footer = (spec) => `<footer><div class="wrap"><a href="/privacy">Privacy</a><span>© ${new Date().getFullYear()} ${esc(spec.name)}</span></div></footer>`;

function section(s) {
  const items = Array.isArray(s.items) ? s.items : [];
  const intro = s.intro ? `<p class="intro">${esc(s.intro)}</p>` : '';
  const h = `<h2>${esc(s.title)}</h2>${intro}`;
  if (s.type === 'steps') return `<section id="steps"><div class="wrap">${h}<ol class="steps">${items.map((i) => `<li><h3>${esc(i.title)}</h3><p class="muted">${esc(i.body)}</p></li>`).join('')}</ol></div></section>`;
  if (s.type === 'faq') return `<section id="faq"><div class="wrap">${h}${items.map((i) => `<details><summary>${esc(i.title)}</summary><p>${esc(i.body)}</p></details>`).join('')}</div></section>`;
  if (s.type === 'pricing') return `<section id="pricing"><div class="wrap">${h}<div class="grid">${items.map((i) => `<div class="card"><h3>${esc(i.title)}</h3>${i.price ? `<div class="price">${esc(i.price)}</div>` : ''}<p>${esc(i.body)}</p></div>`).join('')}</div></div></section>`;
  if (s.type === 'text') return `<section id="about"><div class="wrap">${h}${items.map((i) => `<h3>${esc(i.title)}</h3><p class="muted">${esc(i.body)}</p>`).join('')}</div></section>`;
  if (s.type === 'cta') return `<section><div class="wrap" style="text-align:center">${h}<a class="btn" href="#signup">${esc(items[0]?.title || 'Get started')}</a></div></section>`;
  return `<section id="features"><div class="wrap">${h}<div class="grid">${items.map((i) => `<div class="card"><h3>${esc(i.title)}</h3><p>${esc(i.body)}</p></div>`).join('')}</div></div></section>`;
}

function jsonLd(spec, { siteUrl = '' } = {}) {
  const org = { '@context': 'https://schema.org', '@type': 'Organization', name: spec.name, description: spec.description, ...(siteUrl ? { url: siteUrl } : {}) };
  const faq = (spec.sections || []).find((s) => s.type === 'faq' && s.items?.length);
  const out = [org];
  if (faq) out.push({ '@context': 'https://schema.org', '@type': 'FAQPage', mainEntity: faq.items.map((i) => ({ '@type': 'Question', name: i.title, acceptedAnswer: { '@type': 'Answer', text: i.body } })) });
  return out.map((o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, '\\u003c')}</script>`).join('\n');
}

const favicon = (spec) => { const c = safePalette(spec.palette); const letter = esc(String(spec.name || 'S').trim().charAt(0).toUpperCase() || 'S'); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64"><rect width="64" height="64" rx="14" fill="${c.accent}"/><text x="32" y="43" font-family="system-ui,sans-serif" font-size="34" font-weight="700" text-anchor="middle" fill="${c.onAccent}">${letter}</text></svg>\n`; };

/**
 * spec → files [{ path, content }].
 *   kind      landing | waitlist | app
 *   heroImage the site path of the hero image (e.g. /img/hero.png) or an https URL, or ''
 *   siteUrl   the address the site will live at, when known (canonical links, og:image)
 */
export function renderSite(spec, { kind = 'landing', heroImage = '', siteUrl = '' } = {}) {
  const s = normalizeSpec(spec);
  const app = kind === 'app';
  const title = s.seo.title || `${s.name}: ${s.tagline}`;
  const description = s.seo.description || s.description;
  const sections = kind === 'waitlist' ? s.sections.filter((x) => x.type !== 'pricing').slice(0, 2) : s.sections;
  const heroImg = heroImage ? `<img src="${esc(heroImage)}" alt="${esc(s.hero.imageAlt || s.name)}" width="1200" height="900">` : '';
  const ctaHref = app ? '/login#signup' : '#signup';
  const index = `${head(s, { title, description, path: '/', siteUrl, image: heroImage })}${jsonLd(s, { siteUrl })}
</head>
<body>
${nav(s, { app })}
<main>
<div class="wrap hero${heroImg ? ' has-image' : ''}"><div><h1>${esc(s.hero.headline)}</h1><p class="sub">${esc(s.hero.subheadline)}</p><a class="btn" href="${ctaHref}">${esc(s.hero.cta)}</a></div>${heroImg}</div>
${sections.map(section).join('\n')}
<section id="signup"><div class="wrap"><div class="signup"><h2>${esc(s.signup.title)}</h2>${app
    ? `<p class="muted">${esc(s.description)}</p><a class="btn" href="/login#signup">${esc(s.signup.button)}</a>`
    : `<form class="inline" data-hermoso-lead data-success="${esc(s.signup.success)}"><input type="email" name="email" required placeholder="you@example.com" aria-label="Email address" autocomplete="email"><button class="btn" type="submit">${esc(s.signup.button)}</button></form>`}</div></div></section>
</main>
${footer(s)}
</body>
</html>
`;
  const files = [
    { path: 'index.html', content: index },
    { path: 'styles.css', content: styles(s) },
    { path: 'favicon.svg', content: favicon(s) },
    { path: '404.html', content: `${head(s, { title: `Page not found · ${s.name}`, description })}<meta name="robots" content="noindex">\n</head>\n<body>\n${nav(s)}\n<main class="wrap" style="padding:80px 20px"><h1>Page not found</h1><p class="muted">There is nothing at this address.</p><a class="btn" href="/">Go to the home page</a></main>\n</body>\n</html>\n` },
    { path: 'llms.txt', content: `# ${s.name}\n\n> ${s.tagline}\n\n${s.description}\n\n${sections.filter((x) => x.type === 'features').flatMap((x) => x.items).map((i) => `- ${i.title}: ${i.body}`).join('\n')}\n` },
  ];
  if (app) files.push(...appFiles(s, { description }));
  return files;
}

/** Fill gaps so a partial or hand-written spec still renders. */
export function normalizeSpec(spec = {}) {
  const name = String(spec.name || 'My site').slice(0, 80);
  const str = (v, d = '') => String(v ?? d).slice(0, 600);
  const sections = (Array.isArray(spec.sections) ? spec.sections : []).slice(0, 8).map((x) => ({ type: ['features', 'steps', 'faq', 'pricing', 'text', 'cta'].includes(x?.type) ? x.type : 'features', title: str(x?.title, 'Why it helps'), intro: x?.intro ? str(x.intro) : '', items: (Array.isArray(x?.items) ? x.items : []).slice(0, 12).map((i) => ({ title: str(i?.title).slice(0, 120), body: str(i?.body), ...(i?.price ? { price: str(i.price).slice(0, 40) } : {}) })) }));
  return {
    ...spec, name, lang: spec.lang || 'en',
    tagline: str(spec.tagline, ''), description: str(spec.description, ''),
    palette: spec.palette || {}, font: spec.font || 'sans',
    hero: { headline: str(spec.hero?.headline, name).slice(0, 140), subheadline: str(spec.hero?.subheadline, spec.description || ''), cta: str(spec.hero?.cta, 'Get started').slice(0, 40), imagePrompt: spec.hero?.imagePrompt ? str(spec.hero.imagePrompt) : '', imageAlt: spec.hero?.imageAlt ? str(spec.hero.imageAlt) : '' },
    sections,
    signup: { title: str(spec.signup?.title, 'Get updates'), button: str(spec.signup?.button, 'Sign up').slice(0, 40), success: str(spec.signup?.success, 'Thanks! You are on the list.') },
    seo: { title: str(spec.seo?.title, '').slice(0, 70), description: str(spec.seo?.description, '').slice(0, 170) },
    app: { itemName: str(spec.app?.itemName, 'note').toLowerCase().replace(/[^a-z ]/g, '').slice(0, 30) || 'note', dashboardTitle: str(spec.app?.dashboardTitle, `Your ${name}`), welcomeEmailSubject: str(spec.app?.welcomeEmailSubject, `Welcome to ${name}`), welcomeEmailBody: str(spec.app?.welcomeEmailBody, `Thanks for signing up for ${name}.`) },
  };
}

function appFiles(s, { description }) {
  const item = s.app.itemName;
  const login = `${head(s, { title: `Sign in · ${s.name}`, description })}<meta name="robots" content="noindex">
</head>
<body>
${nav(s)}
<main class="app">
<h1 id="mode-title">Sign in</h1>
<form id="auth" class="row" autocomplete="on">
<input type="email" name="email" required placeholder="you@example.com" aria-label="Email" autocomplete="email">
<input type="password" name="password" required minlength="8" placeholder="Password (8+ characters)" aria-label="Password" autocomplete="current-password">
<button class="btn" type="submit">Continue</button>
</form>
<p class="err" id="err" role="alert"></p>
<p class="muted"><a href="#" id="switch">New here? Create an account</a></p>
</main>
<script src="/app.js"></script>
</body>
</html>
`;
  const dash = `${head(s, { title: `${s.app.dashboardTitle} · ${s.name}`, description })}<meta name="robots" content="noindex">
</head>
<body>
${nav(s)}
<main class="app">
<div class="row" style="justify-content:space-between;align-items:center"><h1>${esc(s.app.dashboardTitle)}</h1><button class="btn ghost" id="logout" type="button">Sign out</button></div>
<p class="muted" id="who"></p>
<form id="add" class="row"><input type="text" name="title" required maxlength="200" placeholder="New ${esc(item)}" aria-label="New ${esc(item)}"><button class="btn" type="submit">Add ${esc(item)}</button></form>
<ul id="items"></ul>
<p class="err" id="err" role="alert"></p>
</main>
<script src="/app.js"></script>
</body>
</html>
`;
  const js = `(function(){
  var $=function(s){return document.querySelector(s);};
  function j(url,opt){return fetch(url,Object.assign({headers:{'content-type':'application/json','accept':'application/json'},credentials:'same-origin'},opt||{})).then(function(r){return r.json().then(function(b){if(!r.ok||b.ok===false)throw new Error(b.error||('Error '+r.status));return b;});});}
  var auth=$('#auth');
  if(auth){var mode=location.hash==='#signup'?'signup':'login';
    function show(){$('#mode-title').textContent=mode==='signup'?'Create your account':'Sign in';$('#switch').textContent=mode==='signup'?'Have an account? Sign in':'New here? Create an account';auth.password.autocomplete=mode==='signup'?'new-password':'current-password';}
    show();$('#switch').addEventListener('click',function(e){e.preventDefault();mode=mode==='signup'?'login':'signup';show();});
    auth.addEventListener('submit',function(e){e.preventDefault();$('#err').textContent='';
      j('/_hermoso/auth/'+mode,{method:'POST',body:JSON.stringify({email:auth.email.value,password:auth.password.value})})
        .then(function(){return mode==='signup'?j('/api/welcome',{method:'POST'}).catch(function(){}):null;})
        .then(function(){location.href='/app';}).catch(function(err){$('#err').textContent=err.message;});});
    return;}
  var list=$('#items');if(!list)return;
  function render(items){list.innerHTML='';items.forEach(function(it){var li=document.createElement('li');var t=document.createElement('span');t.textContent=it.title;var b=document.createElement('button');b.className='btn ghost';b.type='button';b.textContent='Delete';b.onclick=function(){j('/api/items/'+it.id,{method:'DELETE'}).then(load);};li.appendChild(t);li.appendChild(b);list.appendChild(li);});}
  function load(){return j('/api/items').then(function(b){render(b.items);}).catch(function(err){if(/sign in/i.test(err.message))location.href='/login';else $('#err').textContent=err.message;});}
  j('/_hermoso/auth/me').then(function(b){if(!b.user){location.href='/login';return;}$('#who').textContent='Signed in as '+b.user.email;load();});
  $('#add').addEventListener('submit',function(e){e.preventDefault();var f=e.target;j('/api/items',{method:'POST',body:JSON.stringify({title:f.title.value})}).then(function(){f.reset();return load();}).catch(function(err){$('#err').textContent=err.message;});});
  $('#logout').addEventListener('click',function(){j('/_hermoso/auth/logout',{method:'POST'}).then(function(){location.href='/';});});
})();
`;
  const worker = `// Server code for this site: an ordinary Workers module. The runtime signs users in (/_hermoso/auth/*) and passes the
// signed-in user to this code in the x-hermoso-user-id / x-hermoso-user-email headers. env.DB is the site's own database.
const json = (status, body) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' } });
const DDL = 'CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, user_id TEXT NOT NULL, title TEXT NOT NULL, created INTEGER NOT NULL)';

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const userId = request.headers.get('x-hermoso-user-id');
    const email = request.headers.get('x-hermoso-user-email');
    if (!userId) return json(401, { ok: false, error: 'Please sign in.' });
    await env.DB.prepare(DDL).run();
    if (url.pathname === '/api/welcome' && request.method === 'POST') {
      if (env.EMAIL) { try { await env.EMAIL.send({ to: email, template: 'welcome', data: { email } }); } catch (e) { console.warn('welcome email not sent:', e.message); } }
      return json(200, { ok: true });
    }
    if (url.pathname === '/api/items' && request.method === 'GET') {
      const r = await env.DB.prepare('SELECT id, title, created FROM items WHERE user_id = ? ORDER BY id DESC LIMIT 200').bind(userId).all();
      return json(200, { ok: true, items: r.results });
    }
    if (url.pathname === '/api/items' && request.method === 'POST') {
      const b = await request.json().catch(() => ({}));
      const title = String(b.title || '').trim().slice(0, 200);
      if (!title) return json(400, { ok: false, error: 'Give it a title.' });
      const r = await env.DB.prepare('INSERT INTO items (user_id, title, created) VALUES (?, ?, ?)').bind(userId, title, Date.now()).run();
      return json(200, { ok: true, id: r.meta?.last_row_id ?? null });
    }
    const m = /^\\/api\\/items\\/(\\d+)$/.exec(url.pathname);
    if (m && request.method === 'DELETE') {
      await env.DB.prepare('DELETE FROM items WHERE id = ? AND user_id = ?').bind(Number(m[1]), userId).run();
      return json(200, { ok: true });
    }
    return json(404, { ok: false, error: 'Not found.' });
  },
};
`;
  const welcome = `<!doctype html><html><head><meta charset="utf-8"><title>${esc(s.app.welcomeEmailSubject)}</title></head>
<body style="font-family:system-ui,sans-serif;color:#111;max-width:520px;margin:0 auto;padding:24px">
<h1 style="font-size:22px">${esc(s.app.welcomeEmailSubject)}</h1>
<p>${esc(s.app.welcomeEmailBody)}</p>
<p>You signed up as {{email}}.</p>
</body></html>
`;
  return [
    { path: 'login.html', content: login },
    { path: 'app.html', content: dash },
    { path: 'app.js', content: js },
    { path: 'functions/_worker.js', content: worker },
    { path: 'hermoso.json', content: JSON.stringify({ api: ['/api/'] }, null, 2) + '\n' },
    { path: 'emails/welcome.html', content: welcome },
  ];
}
