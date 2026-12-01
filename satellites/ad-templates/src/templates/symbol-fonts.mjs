import { launchWithRetry } from '../lib/chrome-launch.mjs';
import path from 'node:path';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const FONT_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts');
export const SYMBOL_MANIFEST = JSON.parse(readFileSync(path.join(FONT_DIR, 'symbols.json'), 'utf8'));
export const SYMBOL_FAMILY = SYMBOL_MANIFEST.family;
export const SCRIPT_MANIFEST = (() => { try { return JSON.parse(readFileSync(path.join(FONT_DIR, 'scripts.json'), 'utf8')); } catch { return { faces: [] }; } })();
export const FALLBACK_FACES = [...SYMBOL_MANIFEST.faces, ...(Array.isArray(SCRIPT_MANIFEST.faces) ? SCRIPT_MANIFEST.faces : [])];

let _css = null;
/** The @font-face rules for the symbol family (symbols + the script faces, embedded data: URIs), built once. */
export function symbolFontFaceCss() {
  if (_css != null) return _css;
  let out = '';
  for (const f of FALLBACK_FACES) {
    let b64 = '';
    try { b64 = readFileSync(path.join(FONT_DIR, f.file)).toString('base64'); } catch { continue; }
    out += `@font-face{font-family:'${SYMBOL_FAMILY}';src:url(data:font/ttf;base64,${b64}) format('truetype');font-weight:100 900;font-style:normal;unicode-range:${f.unicodeRange};font-display:block}`;
  }
  return (_css = out);
}

/** Does any face's unicode-range hold this code point? Pure (reads the manifest). */
export function symbolCovers(cp) {
  for (const f of FALLBACK_FACES) for (const r of f.unicodeRange.split(',')) {
    const m = /^U\+([0-9A-F]+)(?:-([0-9A-F]+))?$/i.exec(r.trim()); if (!m) continue;
    const a = parseInt(m[1], 16), b = m[2] ? parseInt(m[2], 16) : a;
    if (cp >= a && cp <= b) return true;
  }
  return false;
}

/**
 * Runs IN THE PAGE (page.evaluate(symbolFallbackInPage, SYMBOL_FAMILY)); our code over DevTools, so the page's
 * script-src 'none' does not govern it. Puts the family into every font stack the page resolves, right AFTER the
 * page's own web fonts and BEFORE the first host-installed or generic family:
 *   • a web font the design loaded keeps every glyph it has, symbols included (the designer chose it);
 *   • a HOST font never gets to answer for a symbol: a host's fallback fonts may claim symbols they cannot draw and
 *     paint an empty or crossed box, and a family appended after them is never reached, so ours goes before them.
 *     Our faces cover no letters and no space, so the line's metrics
 *     and every letter still come from the author's stack.
 * Covers same-origin style rules (so ::before icons), then every element whose resolved stack still lacks it (UA-styled
 * controls, inline styles, the root). CSS-wide keywords are left alone; a var() value gets the family appended.
 * Returns how many stacks it changed.
 */
export function symbolFallbackInPage(family, opts = {}) {
  const q = `"${family}"`, has = (v) => String(v).includes(family);
  const kw = /^\s*(inherit|initial|unset|revert|revert-layer)\s*$/i;
  const unq = (f) => f.trim().replace(/^["']|["']$/g, '').toLowerCase();
  const web = new Set(); for (const f of document.fonts) { const n = unq(f.family); if (n !== family.toLowerCase()) web.add(n); }
  const split = (v) => { const out = []; let cur = '', qch = ''; for (const ch of v) { if (qch) { cur += ch; if (ch === qch) qch = ''; } else if (ch === '"' || ch === "'") { qch = ch; cur += ch; } else if (ch === ',') { out.push(cur.trim()); cur = ''; } else cur += ch; } if (cur.trim()) out.push(cur.trim()); return out; };
  const withUs = (v) => {
    if (/var\(/i.test(v)) return `${v}, ${q}`;
    const list = split(v); let at = list.findIndex((f) => !web.has(unq(f)));
    if (at < 0) at = list.length;
    list.splice(at, 0, q); return list.join(', ');
  };
  let n = 0;
  const walk = (rules) => {
    for (const r of rules) {
      try {
        if (r.style && r.constructor && r.constructor.name !== 'CSSFontFaceRule') {
          const v = r.style.getPropertyValue('font-family');
          if (v && !kw.test(v) && !has(v)) { r.style.setProperty('font-family', withUs(v), r.style.getPropertyPriority('font-family')); n++; }
        }
        if (r.cssRules) walk(r.cssRules);
      } catch {}
    }
  };
  for (const sh of document.styleSheets) { try { walk(sh.cssRules); } catch {} }
  const fix = (el) => {
    try {
      const v = getComputedStyle(el).fontFamily;
      if (v && !has(v)) { el.style.setProperty('font-family', withUs(v), 'important'); n++; }
    } catch {}
  };
  for (const el of document.querySelectorAll('*')) fix(el);
  if (opts.observe && !window.__hmSymObserver) {
    try {
      window.__hmSymObserver = new MutationObserver((recs) => {
        for (const r of recs) for (const nd of r.addedNodes) {
          if (nd.nodeType !== 1) continue;
          fix(nd); for (const el of nd.querySelectorAll('*')) fix(el);
        }
      });
      window.__hmSymObserver.observe(document.documentElement, { childList: true, subtree: true });
    } catch {}
  }
  return n;
}

/**
 * Runs IN THE PAGE: put our @font-face rules in (once — a document that already carries them, like a custom design,
 * is left alone) and LOAD every face now. A unicode-range face otherwise loads on first use, so a symbol that appears on
 * a later frame (a typed ☰, a bubble that pops in) would be captured blank while its face is still being fetched
 * (font-display:block). Returns whether the faces were added here.
 */
export async function symbolFacesInPage(family, css) {
  const unq = (f) => String(f).trim().replace(/^["']|["']$/g, '').toLowerCase();
  const ours = () => [...document.fonts].filter((f) => unq(f.family) === family.toLowerCase());
  let added = false;
  if (!ours().length && css) {
    const st = document.createElement('style'); st.setAttribute('data-hm-symbols', ''); st.textContent = css;
    (document.head || document.documentElement).appendChild(st); added = true;
    void document.documentElement.offsetHeight;
  }
  await Promise.race([Promise.all(ours().map((f) => f.load().catch(() => null))), new Promise((r) => setTimeout(r, 8000))]);
  return added;
}

const withKeychainFlags = (o) => ({ ...o, args: ['--use-mock-keychain', '--password-store=basic', ...(o?.args || [])] });

/**
 * THE ONE WAY A TEMPLATE / OVERLAY RENDERER GETS ITS CHROME. `const puppeteer = await symbolSafeChrome()`
 * in place of `(await import('puppeteer-core')).default`: every browser it launches hands out pages whose setContent,
 * once the document has loaded, puts the symbol faces in, loads them, and runs symbolFallbackInPage (observing later
 * nodes). So every preset template, the motion film and a custom design draw ☰ ✎ ⚙ ➜ from OUR faces on every
 * host. A renderer that imports puppeteer-core directly would bypass this; none do.
 */
export async function symbolSafeChrome() {
  const { default: puppeteer } = await import('puppeteer-core');
  return {
    launch: async (opts) => withSymbolFonts(await launchWithRetry((o) => puppeteer.launch(withKeychainFlags(o)), opts)),
    executablePath: (...a) => puppeteer.executablePath(...a),
  };
}

/** Apply the fallback to one loaded page (idempotent). Never fatal: a page it cannot reach renders as before. */
export async function applySymbolFallback(page) {
  try {
    await page.evaluate(symbolFacesInPage, SYMBOL_FAMILY, symbolFontFaceCss());
    await page.evaluate(symbolFallbackInPage, SYMBOL_FAMILY, { observe: true });
    await page.evaluate(() => Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 8000))]).then(() => true));
  } catch {}
  return page;
}

/** Wrap a launched browser so every page it opens gets applySymbolFallback after each setContent. Returns the browser. */
export function withSymbolFonts(browser) {
  if (!browser || browser.__hmSymbols) return browser;
  const newPage = browser.newPage.bind(browser);
  browser.newPage = async (...a) => {
    const page = await newPage(...a);
    const setContent = page.setContent.bind(page);
    page.setContent = async (html, o) => { const r = await setContent(html, o); await applySymbolFallback(page); return r; };
    page.__hmSymbols = true;
    return page;
  };
  browser.__hmSymbols = true;
  return browser;
}
