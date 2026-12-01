
const list = (v) => (Array.isArray(v) ? v : v ? [v] : []).map((x) => (typeof x === 'string' ? x : x?.name || x?.title || '')).map((s) => String(s).trim()).filter(Boolean);

/**
 * @param {object} b  brand profile ({ name, domain, summary, voice, products, palette, fonts, logo, product, ... })
 * @returns {string}  '' when there is no brand
 */
export function brandContext(b) {
  if (!b || !b.name) return '';
  const lines = [];
  const f = (k, v) => { if (v) lines.push(`${k}: ${v}`); };
  f('Company', b.name);
  f('Website', b.domain);
  f('What they do', b.summary || b.sells || b.description);
  f('Category', b.category);
  f('Audience', b.audience);
  f('Voice', b.voice || b.tone);
  if (b.logo) lines.push('Brand logo: ON FILE. Never spell the brand name out as a drawn text wordmark to substitute for it. An IMAGE ad gets this real logo placed in the spot its layout reserves for it (design a clean lockup placement); a VIDEO shows it only on an end card or lockup the user asks for, none by default.');
  if (b.physical_product !== false && (b.product || list(b.productPhotos).length)) lines.push('Product photo: ON FILE. It rides with every product render as the reference, so the model builds the ACTUAL product (and its real label) into the scene. Art-direct around the real product; never invent a different-looking product.');
  const names = list(b.products);
  if (names.length) lines.push(`Product names (use these EXACT names when an ad centers on a specific one; never invent product names): ${names.slice(0, 20).join(', ')}`);
  const photos = list(b.productPhotos).length;
  if (b.physical_product !== false || photos) lines.push(photos ? `Product photo library: ${photos} distinct photo${photos === 1 ? '' : 's'} on file.` : 'Product photo library: none on file.');
  if (b.appScreens && list(b.appScreens.screens || b.appScreens).length) lines.push(`App screens: ${list(b.appScreens.screens || b.appScreens).length} on file.`);
  if (b.pronounce) lines.push(`Brand name spoken aloud: pronounced "${b.pronounce}". Spoken lines still WRITE the name as "${b.name}".`);
  const comps = list(b.competitors).slice(0, 8);
  if (comps.length) lines.push(`Key competitors: ${comps.join(', ')}. Study how they position and advertise so THIS brand stands apart; never copy their name, logo or claims.`);
  if (b.physical_product === false) lines.push('SERVICE BUSINESS: there is NO physical product. NEVER invent a box, bottle, package, card or device to represent the brand. Build the ad on people and outcomes, bold typography or the real service in action.');
  if (list(b.palette).length) lines.push(`Brand palette (use these EXACT colours in the design): ${list(b.palette).join(', ')}`);
  if (b.colorRoles) lines.push(`Palette usage: ${b.colorRoles}`);
  if (list(b.fonts).length) lines.push(`Brand typography (first = headlines, second = body): ${list(b.fonts).join(', ')}`);
  if (list(b.aesthetics).length) lines.push(`Brand aesthetic: ${list(b.aesthetics).join(', ')}`);
  if (list(b.values).length) lines.push(`What the brand stands for: ${list(b.values).map((s) => `“${s}”`).join(' · ')}`);
  if (b.photographyStyle) lines.push(`Photographic style: ${b.photographyStyle}`);
  if (list(b.lifestyleImages).length) lines.push('REAL brand-environment photos: ON FILE. Ground lifestyle scenes in those references instead of inventing a generic setting.');
  if (list(b.customerVoice).length) lines.push(`Real customer language (echo these phrases in the brand voice): ${list(b.customerVoice).map((s) => `“${s}”`).join(' · ')}`);
  if (list(b.notes).length) lines.push(`Also learned: ${list(b.notes).join(' | ')}`);
  if (b.playbook) {
    const p = b.playbook;
    const hooks = (p.hooks || []).slice(0, 6).map((h) => `“${h.text || h}”`).join(' · ');
    const angles = (p.angles || []).slice(0, 4).map((a) => a.title || a).filter(Boolean).join(', ');
    const formats = (p.formats || []).slice(0, 5).join(', ');
    const bits = [
      hooks && `Hooks proven in this space (from OTHER advertisers: copy the STRUCTURE and energy only, never their figures or claims): ${hooks}`,
      angles && `Angles that work: ${angles}`,
      formats && `Formats that work: ${formats}`,
    ].filter(Boolean);
    if (bits.length) lines.push(`CREATIVE PLAYBOOK (from the long-running ads in this brand's space):\n${bits.join('\n')}`);
  }
  return lines.join('\n');
}

/** What is on file, for the template-requirements gate. */
export function brandInventory(b, { attachedProduct = false } = {}) {
  return {
    products: list(b?.productPhotos).length || (b?.product ? 1 : 0),
    screens: list(b?.appScreens?.screens || b?.appScreens).length,
    hasAttachedProduct: !!attachedProduct,
  };
}
