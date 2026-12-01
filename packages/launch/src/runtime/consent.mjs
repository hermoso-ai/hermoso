import { CONSENT_JS_PATH, esc } from './constants.mjs';

export { CONSENT_JS_PATH };
export const PRIVACY_PATHS = Object.freeze(['/privacy', '/privacy.html', '/privacy/']);
export const PRIVACY_SOURCES = Object.freeze(['/privacy.html', '/privacy/index.html']);
export const CONSENT_JS = `(function(){
  var K='hermoso_consent',DAYS=180;window.dataLayer=window.dataLayer||[];function gtag(){dataLayer.push(arguments);}
  var ALL=['analytics_storage','ad_storage','ad_user_data','ad_personalization'];
  function state(v){var o={};ALL.forEach(function(k){o[k]=v;});return o;}
  function read(){try{var j=JSON.parse(localStorage.getItem(K)||'null');if(j&&j.at&&Date.now()-j.at<DAYS*864e5)return j;}catch(_){}return null;}
  function apply(v,update){gtag('consent',update?'update':'default',state(v));try{document.dispatchEvent(new CustomEvent('hermoso:consent',{detail:state(v)}));}catch(_){}}
  var saved=read();apply(saved?saved.v:'denied',false);
  function choose(v){try{localStorage.setItem(K,JSON.stringify({v:v,at:Date.now()}));}catch(_){}apply(v,true);var b=document.getElementById('hermoso-consent');if(b)b.remove();}
  function show(){if(document.getElementById('hermoso-consent'))return;var d=document.createElement('div');d.id='hermoso-consent';d.setAttribute('role','dialog');d.setAttribute('aria-label','Cookies');
    d.style.cssText='position:fixed;left:12px;right:12px;bottom:12px;z-index:2147483646;max-width:560px;margin:0 auto;background:#fff;color:#0a0a0a;border:1px solid #e5e5e5;border-radius:12px;box-shadow:0 8px 30px rgba(0,0,0,.12);padding:14px 16px;font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif';
    d.innerHTML='<p style="margin:0 0 10px">We use cookies to measure visits and, with your OK, our ads. <a href="/privacy" style="color:inherit">Privacy</a></p><div style="display:flex;gap:8px;justify-content:flex-end;flex-wrap:wrap"><button type="button" data-v="denied" style="font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #d4d4d4;background:#fff;color:#0a0a0a;cursor:pointer">Only necessary</button><button type="button" data-v="granted" style="font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #0a0a0a;background:#0a0a0a;color:#fff;cursor:pointer">Accept</button></div>';
    d.addEventListener('click',function(e){var v=e.target&&e.target.getAttribute&&e.target.getAttribute('data-v');if(v)choose(v);});document.body.appendChild(d);}
  document.addEventListener('click',function(e){var t=e.target&&e.target.closest&&e.target.closest('[data-hermoso-consent]');if(t){e.preventDefault();show();}});
  if(!saved){if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',show);else show();}
})();`;
export const consentScriptTag = () => `<script src="${CONSENT_JS_PATH}"></script>`;

/** consent settings: { banner, privacy, siteName, contact, platforms: ['…'], updatedAt }. */
export function privacyPage(c = {}, { host = '' } = {}) {
  const name = c.siteName || host || 'this site';
  const plats = (c.platforms || []).filter(Boolean);
  const updated = c.updatedAt ? new Date(c.updatedAt).toISOString().slice(0, 10) : '';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Privacy · ${esc(name)}</title>`
    + '<style>body{margin:0;background:#fafafa;color:#0a0a0a;font:16px/1.6 system-ui,-apple-system,Segoe UI,sans-serif;padding:24px 16px}main{max-width:680px;margin:0 auto}h1{font-size:26px}h2{font-size:18px;margin-top:28px}small{color:#666}button{font:inherit;padding:8px 12px;border-radius:8px;border:1px solid #d4d4d4;background:#fff;cursor:pointer}</style></head><body><main>'
    + `<h1>Privacy</h1><p><small>${updated ? `Updated ${esc(updated)}. ` : ''}This page describes what ${esc(name)} measures. It is a plain-language summary, not legal advice.</small></p>`
    + `<h2>What is measured</h2><p>${esc(name)} may count visits: the pages viewed, the address a visitor came from, campaign parameters in the link (utm_…) and ad click ids. When you fill in a form, the details you type are sent to ${esc(name)}'s owner.</p>`
    + `<h2>Cookies</h2><p>With your consent, a first-party cookie remembers your visit so a later sign-up can be tied to the ad or link that brought you. If you choose "Only necessary", nothing that identifies you is kept, and nothing is sent to an advertising platform.</p>`
    + (plats.length ? `<h2>Advertising platforms</h2><p>With your consent, a sign-up or purchase may be reported to these platforms to measure ${esc(name)}'s ads: ${plats.map(esc).join(', ')}. Email addresses and phone numbers are hashed before they are sent.</p>` : '')
    + (c.banner ? `<h2>Your choices</h2><p>You can change your choice at any time: <button type="button" data-hermoso-consent>Cookie settings</button>.</p>` : '')
    + (c.contact ? `<h2>Contact</h2><p>Questions or a request to see or delete your data: <a href="mailto:${esc(c.contact)}">${esc(c.contact)}</a>.</p>` : '')
    + `${c.banner ? `<script src="${CONSENT_JS_PATH}"></script>` : ''}</main></body></html>`;
}

/** Whether this path gets the generated privacy page: the site turned it on and ships no privacy page of its own. */
export function servesPrivacy(pathname, files, consent) {
  if (!consent?.privacy || !PRIVACY_PATHS.includes(pathname)) return false;
  return !PRIVACY_SOURCES.some((p) => Object.prototype.hasOwnProperty.call(files || {}, p));
}
