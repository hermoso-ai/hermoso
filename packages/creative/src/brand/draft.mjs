
import { resolveContext } from '../context.mjs';
import { completeJson } from '../llm.mjs';
import { withHold, allowed } from '../media.mjs';
import { BRAND_SCHEMA, BRAND_DRAFT_SYSTEM } from './schema.mjs';
import { buildVoiceGuide } from './voice.mjs';
import { fallbackBrandProfile, fallbackReason } from './fallback.mjs';
import { cleanCreatorName, brandNameIsPlaceholder } from './names.mjs';
import { resolveBioLinkDomain, creatorDomainAllowed } from './bio-link.mjs';

let brandExtract = null;
async function extractor() {
  if (!brandExtract) brandExtract = await import('@hermoso/brand-extract');
  return brandExtract;
}

const BRIEF_NOTE = '\nBe BRIEF: every field at its minimum useful length — short phrases, no long quotes.';

/** One sentence telling the model which language to write the profile in ('' for English or unset). */
export function languageNote(language) {
  const l = String(language || '').trim();
  if (!l || /^(en|en-[a-z]{2}|english)$/i.test(l)) return '';
  return `\n\nWrite every text field of the profile in ${l} (the language this brand's content is made in). Keep the brand name, product names, font names and hex codes exactly as they are.`;
}

/** Which door an input comes through, or '' when there is nothing to draft from. A sentence in the website field is a description. */
export function draftDoor(input = {}) {
  const social = input.social || {};
  const handle = String(social.handle || '').replace(/^@/, '').trim();
  if (handle && social.platform) return 'social';
  const domain = String(input.domain || input.url || '').trim();
  const description = String(input.description || '').trim();
  if (description && !domain) return 'describe';
  if (domain && /\s/.test(domain) && !description) return 'describe';
  if (domain) return 'website';
  if (description) return 'describe';
  return '';
}

/** The brief the drafting model reads for a website draft. */
export function websiteBrief(domain, { siteText = '', colors = [], fonts = [] } = {}) {
  return `Company website: ${domain}\n\nHomepage text:\n${siteText || '(could not fetch the site - infer from the domain name and anything you know, and never say in the profile that the site could not be read)'}\n\n` +
    `${colors.length ? `Brand colours found on their site (pick their real BRAND palette; ignore generic greys/utility colours):\n${colors.join(', ')}\n\n` : ''}` +
    `${fonts.length ? `Fonts found on their site (pick their real BRAND fonts; ignore system fallbacks):\n${fonts.join(', ')}\n\n` : ''}Draft their brand profile.`;
}

/** The brief for a description draft. */
export function describeBrief(description) {
  return `This brand has NO website yet - draft their profile from how they describe themselves IN THEIR OWN WORDS:\n\n"${description}"\n\n` +
    'Infer category, audience, voice and visual style from what they said; do NOT pad with invented specifics. Leave domain empty and NEVER invent a website or URL. ' +
    'Set physical_product true only if they clearly sell a physical product, else false.';
}

/** The brief for a creator draft. */
export function socialBrief({ handle, platform, name, bio, followers, linkShown, linkIsTheirs, posts = [] }) {
  return `This is a CREATOR / influencer - their "brand" is their PERSONAL brand on ${platform}. Draft their profile from their account @${handle}.\n\n` +
    `Name: ${name || handle}\nBio: ${bio || '(none)'}\n${followers ? `Followers: ${followers}\n` : ''}` +
    `${linkShown ? `Link in bio: ${linkShown}${linkIsTheirs ? '' : ' (NOT their own site — a sponsor, affiliate, social or link-in-bio page; do not use it as their domain)'}\n` : ''}` +
    `Recent post captions:\n${posts.length ? posts.map((p) => '- ' + p).join('\n') : '(none)'}\n\n` +
    'Draft their profile as a personal brand: what they make content about, who follows them, their voice and look. Set physical_product true only if they sell their own physical product.';
}

function bioLinkDeps(fetchOpts = {}) {
  return {
    async followRedirect(u) {
      const { assertPublicUrl } = await extractor();
      await assertPublicUrl(u, { allowPrivate: !!fetchOpts.allowPrivate });
      const f = fetchOpts.fetch || globalThis.fetch;
      const r = await f(u, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(6000) });
      try { await r.body?.cancel?.(); } catch {}
      return r.headers.get('location') || '';
    },
    async fetchPage(u) {
      const { fetchText } = await extractor();
      return fetchText(u, { ...fetchOpts, timeoutMs: 6000, maxBytes: 2 * 1024 * 1024 });
    },
  };
}

/**
 * Draft a brand profile.
 * @param {object} input
 * @param {string} [input.domain]          website (domain or URL)
 * @param {string} [input.description]     the brand in the person's own words (no website)
 * @param {object} [input.social]          { handle, platform, name|displayName, bio, followers, link, avatar, posts[] }
 * @param {string} [input.language]        language to write the profile in
 * @param {object} [input.kit]             a brand kit already read by @hermoso/brand-extract (skips the site read)
 * @param {object} [input.extractOptions]  options for extractBrand (fetch, allowPrivate, archive …)
 * @param {boolean} [input.followBioLink]  resolve a creator's bio link (at most one fetch). Default true.
 * @param {boolean} [input.voiceGuide]     extract a voice guide from real copy. Default true.
 * @param {boolean} [input.fallback]       return a provisional profile when the model cannot run. Default true.
 * @param {object} [ctxIn]                 creative context (providers, hooks …)
 * @returns {Promise<{ profile, assets, siteRead, door, provisional, reason? }>}
 */
export async function draftBrand(input = {}, ctxIn = {}) {
  const door = draftDoor(input);
  if (!door) throw Object.assign(new Error('Give a website, a description, or a social profile to draft from.'), { code: 'NOTHING_TO_DRAFT', status: 400 });
  const ctx = await resolveContext(ctxIn);
  await allowed(ctx, 'brand.draft', { door });

  const description = String(input.description || (door === 'describe' ? input.domain || '' : '')).trim().slice(0, 2000);
  const extractOptions = input.extractOptions || {};
  const assets = { logo: '', logoIsSiteIcon: false, icon: '', products: [], images: [], avatar: '' };
  let brief = '', draftDomain = '', voiceText = '', siteRead = true, socials = [], recentPosts = [];
  let creator = null, kit = null;
  let fallbackInput = { description };

  if (door === 'social') {
    const s = input.social;
    const handle = String(s.handle).replace(/^@/, '').trim().slice(0, 60);
    const platform = String(s.platform).toLowerCase().trim();
    const displayName = String(s.displayName || s.name || '').trim();
    const bio = String(s.bio || '').trim();
    const posts = (Array.isArray(s.posts) ? s.posts : []).map((t) => String(t?.text ?? t ?? '').replace(/\s+/g, ' ').trim()).filter((t) => t.length > 3).slice(0, 6).map((t) => t.slice(0, 220));
    socials = [{ platform, handle }];
    creator = { handle, name: displayName, bio };
    assets.avatar = String(s.avatar || '');
    let linkShown = String(s.link || '');
    if (s.link && input.followBioLink !== false) {
      const r = await resolveBioLinkDomain(s.link, creator, bioLinkDeps(extractOptions)).catch(() => ({ domain: '', url: '' }));
      draftDomain = r.domain || '';
      linkShown = r.url || linkShown;
    }
    recentPosts = posts;
    voiceText = [bio, ...posts].filter(Boolean).join('\n');
    fallbackInput = { handle, platform, displayName, bio, socials, domain: draftDomain };
    if (!displayName && !bio && !posts.length) {
      const e = Object.assign(new Error(`There is nothing in @${handle}'s profile to draft from. Pass the profile's name, bio or recent posts.`), { code: 'SOCIAL_PROFILE_EMPTY', status: 422 });
      if (input.fallback === false) throw e;
      return provisional('social', fallbackInput, e, { assets, siteRead: false });
    }
    brief = socialBrief({ handle, platform, name: displayName, bio, followers: s.followers, linkShown, linkIsTheirs: !!draftDomain, posts });
  } else if (door === 'describe') {
    brief = describeBrief(description);
    voiceText = description;
    fallbackInput = { description };
  } else {
    const { extractBrand, cleanHost, draftFontsFromSite } = await extractor();
    const domain = cleanHost(input.domain || input.url);
    if (!domain) throw Object.assign(new Error(`"${String(input.domain).slice(0, 60)}" is not a website address.`), { code: 'BAD_DOMAIN', status: 400 });
    draftDomain = domain;
    kit = input.kit || await extractBrand(input.domain || input.url, extractOptions).catch(() => null);
    const siteText = String(kit?.copy?.pagesText || kit?.copy?.text || '');
    siteRead = !!kit && !kit.parked && siteText.length >= 500;
    voiceText = siteText;
    socials = (kit?.socials || []).filter((x) => x.platform === 'instagram' || x.platform === 'facebook' || x.platform === 'tiktok' || x.platform === 'x' || x.platform === 'youtube' || x.platform === 'linkedin');
    Object.assign(assets, {
      logo: kit?.logo || '', logoIsSiteIcon: !!kit?.logoIsSiteIcon, icon: kit?.icon || '',
      products: kit?.products || [], images: kit?.images || [],
    });
    brief = websiteBrief(domain, { siteText: siteRead ? siteText : '', colors: kit?.colors || [], fonts: kit?.fonts || [] });
    fallbackInput = { domain, siteText: siteRead ? siteText : '', siteTitle: kit?.name || '', siteColors: kit?.colors || [], siteFonts: kit?.fonts || [], socials };
    fallbackInput._fontsFromSite = (modelFonts) => draftFontsFromSite(modelFonts, kit?.fonts || []);
  }

  const system = BRAND_DRAFT_SYSTEM + languageNote(input.language);
  let profile;
  try {
    profile = await withHold(ctx, { op: 'brand.draft', units: { drafts: 1 }, meta: { door } }, async () => {
      const voiceP = input.voiceGuide === false ? Promise.resolve(null)
        : buildVoiceGuide(ctx, { name: draftDomain || creator?.name || '', category: '' }, voiceText);
      let p;
      try { p = await completeJson(ctx, { system, prompt: brief, schema: BRAND_SCHEMA }); }
      catch (e) {
        if (e?.code !== 'PLAN_UNPARSEABLE') throw e;
        p = await completeJson(ctx, { system: system + BRIEF_NOTE, prompt: String(brief).slice(0, 6000), schema: BRAND_SCHEMA });
      }
      const vg = await voiceP.catch(() => null);
      if (vg) p.voiceGuide = vg;
      return p;
    });
  } catch (e) {
    if (input.fallback === false) throw e;
    return provisional(door, fallbackInput, e, { assets, siteRead: false });
  }

  profile.domain = draftDomain || (door === 'describe' ? '' : profile.domain || '');
  if (fallbackInput._fontsFromSite) profile.fonts = fallbackInput._fontsFromSite(profile.fonts);
  if (creator && !draftDomain && profile.domain && !creatorDomainAllowed(profile.domain, creator, creator.bio)) profile.domain = '';
  if (creator && profile.name) profile.name = cleanCreatorName(profile.name, creator.handle) || profile.name;
  if (socials.length) profile.socials = socials;
  if (recentPosts.length) profile.recentPosts = recentPosts;
  profile.profileType = door;
  if (door === 'describe' && brandNameIsPlaceholder(profile.name)) {
    throw Object.assign(new Error('That reads like an idea for something to make rather than a description of you or your business.'), { code: 'NOT_A_BRAND', status: 422 });
  }
  if (!assets.logo && assets.avatar) assets.logo = assets.avatar;
  return { profile, assets, siteRead, door, provisional: false };
}

function provisional(door, fallbackInput, err, { assets, siteRead }) {
  const { _fontsFromSite, ...fi } = fallbackInput;
  const profile = fallbackBrandProfile(door, fi);
  profile.profileType = door;
  if (!assets.logo && assets.avatar) assets.logo = assets.avatar;
  return { profile, assets, siteRead, door, provisional: true, reason: fallbackReason(err), error: String(err?.message || err).slice(0, 300) };
}
