
const PLATFORMS = {
  instagram: { re: /instagram\.com\/([A-Za-z0-9_.]{2,30})/gi, skip: ['p', 'reel', 'reels', 'explore', 'accounts', 'about', 'tv', 'stories', 'direct', 'privacy', 'legal', 'developer', 'instagram'] },
  facebook: { re: /facebook\.com\/([A-Za-z0-9_.\-]{2,40})/gi, skip: ['sharer', 'sharer.php', 'share.php', 'tr', 'plugins', 'dialog', 'profile.php', 'pages', 'groups', 'events', 'watch', 'login', 'help', 'policies', 'privacy', 'business', 'permalink.php', 'people', 'public', 'story.php', 'share'] },
  tiktok: { re: /tiktok\.com\/@([A-Za-z0-9_.]{2,30})/gi, skip: [] },
  x: { re: /(?:twitter|x)\.com\/([A-Za-z0-9_]{2,15})(?![A-Za-z0-9_])/gi, skip: ['share', 'intent', 'home', 'search', 'hashtag', 'i', 'privacy', 'tos', 'login', 'signup', 'settings', 'explore', 'notifications', 'messages', 'twitter', 'x'] },
  youtube: { re: /youtube\.com\/(@[A-Za-z0-9_.\-]{2,40}|c\/[A-Za-z0-9_.\-]{2,60}|channel\/[A-Za-z0-9_\-]{10,40}|user\/[A-Za-z0-9_.\-]{2,40})/gi, skip: [] },
  linkedin: { re: /linkedin\.com\/company\/([A-Za-z0-9_.\-%]{2,80})/gi, skip: [] },
  pinterest: { re: /pinterest\.[a-z.]+\/([A-Za-z0-9_]{3,30})(?=[/"'?#\s]|$)/gi, skip: ['pin', 'search', 'ideas', 'today', 'business', 'login', 'about', 'explore', 'categories'] },
  threads: { re: /threads\.(?:net|com)\/@([A-Za-z0-9_.]{2,30})/gi, skip: [] },
};

function topHandle(html, re, skip) {
  const counts = {};
  const skipSet = new Set(skip);
  re.lastIndex = 0;
  let m;
  while ((m = re.exec(html)) !== null) {
    const h = m[1].toLowerCase().replace(/\/$/, '');
    if (!h || h.length < 2 || skipSet.has(h)) continue;
    counts[h] = (counts[h] || 0) + 1;
  }
  return Object.keys(counts).sort((a, b) => counts[b] - counts[a])[0] || '';
}

/** { instagram, facebook, tiktok, x, youtube, linkedin, pinterest, threads } — only the platforms found. */
export function socialHandlesFrom(html) {
  const h = String(html || '');
  const out = {};
  for (const [name, { re, skip }] of Object.entries(PLATFORMS)) {
    const v = topHandle(h, re, skip);
    if (v) out[name] = v;
  }
  return out;
}

/** The same, as a list: [{ platform, handle }]. */
export function socialAccountsFrom(html) {
  return Object.entries(socialHandlesFrom(html)).map(([platform, handle]) => ({ platform, handle }));
}
