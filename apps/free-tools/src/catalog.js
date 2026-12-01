import * as B from './browser-tools.js';

export const KINDS = ['browser', 'text', 'image', 'video'];
export const SECTIONS = ['Write ad copy', 'Plan and check', 'Design and preview', 'Product photos', 'Fun photo effects', 'Video'];

const text = (name, label, o = {}) => ({ name, label, type: 'text', ...o });
const area = (name, label, o = {}) => ({ name, label, type: 'textarea', ...o });
const url = (name, label, o = {}) => ({ name, label, type: 'url', ...o });
const image = (name, label, o = {}) => ({ name, label, type: 'image', ...o });
const select = (name, label, options, o = {}) => ({ name, label, type: 'select', options, default: options[0].value, ...o });
const number = (name, label, o = {}) => ({ name, label, type: 'number', ...o });
const opts = (...pairs) => pairs.map(([value, label]) => ({ value, label: label || value }));

const PRODUCT = area('product', 'Your product', { required: true, placeholder: 'What it is, what it does, and what makes it different.' });
const AUDIENCE = text('audience', 'Who it is for', { placeholder: 'e.g. busy parents who cook at home' });
const PHOTO = image('image', 'Your photo', { required: true });
const PRODUCT_PHOTO = image('image', 'Your product photo', { required: true, hint: 'One clear photo of the product, ideally on a plain background.' });
const ASPECT = select('aspect', 'Shape', opts(['1:1', 'Square'], ['4:5', 'Portrait 4:5'], ['9:16', 'Vertical 9:16'], ['16:9', 'Wide 16:9']));
const VASPECT = select('aspect', 'Shape', opts(['9:16', 'Vertical 9:16'], ['1:1', 'Square'], ['16:9', 'Wide 16:9']));
const EXTRA = text('extra', 'Anything to add', { placeholder: 'Optional. A detail, a colour, a mood.' });

const v = (s) => (s == null ? '' : String(s).trim());
const line = (label, value) => (v(value) ? `${label}: ${v(value)}\n` : '');
const extra = (i) => (v(i.extra) ? ` ${v(i.extra)}.` : '');
const listSchema = (key, item = { type: 'string' }) => ({ type: 'object', properties: { [key]: { type: 'array', items: item } }, required: [key], additionalProperties: false });
const obj = (props, req = Object.keys(props)) => ({ type: 'object', properties: props, required: req, additionalProperties: false });
const S = { type: 'string' };

const COPYWRITER = 'You are a senior direct-response copywriter for paid social and search ads. Write in plain, natural English. '
  + 'Be specific to the product given. Never invent facts, prices, discounts, reviews, awards or statistics that were not provided. '
  + 'No emojis unless asked. No hashtags unless asked.';

const BROWSER = [
  {
    slug: 'utm-link-builder', title: 'UTM link builder', short: 'Tag any link with UTM parameters so you can see which ad or post sent the visit.',
    section: 'Plan and check', kind: 'browser',
    inputs: [url('url', 'Page link', { required: true, placeholder: 'example.com/product' }),
      text('source', 'Source', { required: true, placeholder: 'facebook, google, newsletter' }),
      text('medium', 'Medium', { placeholder: 'paid_social, cpc, email' }),
      text('campaign', 'Campaign', { placeholder: 'spring_launch' }),
      text('term', 'Term', { placeholder: 'Optional keyword' }),
      text('content', 'Content', { placeholder: 'Optional, e.g. video_a' })],
    run: (i) => [{ type: 'text', text: B.buildUtm(i), copy: true }],
  },
  {
    slug: 'ad-character-counter', title: 'Ad character counter', short: 'Check your ad text against the length each platform shows before it cuts it off.',
    section: 'Plan and check', kind: 'browser',
    inputs: [area('text', 'Your ad text', { required: true })],
    run: (i) => {
      const r = B.countChars(i.text);
      return [{ type: 'note', text: `${r.length} characters, ${r.words} words.` },
        { type: 'table', head: ['Platform', 'Field', 'Shown before "more"', 'Limit', 'Your text'], rows: r.rows.map((x) => [x.platform, x.field, x.shown, x.max, x.status]) }];
    },
  },
  {
    slug: 'aspect-ratio-calculator', title: 'Aspect ratio calculator', short: 'Find the ratio of any size, the crop for a new shape, and the standard ad sizes.',
    section: 'Plan and check', kind: 'browser',
    inputs: [number('width', 'Width in pixels', { required: true, min: 1 }), number('height', 'Height in pixels', { required: true, min: 1 }),
      select('ratio', 'Crop to a new shape', opts(['', 'No crop'], ['1:1'], ['4:5'], ['9:16'], ['16:9'], ['1.91:1'], ['2:3']))],
    run: (i) => {
      const r = B.aspectInfo(i);
      const out = [{ type: 'note', text: `Ratio ${r.simplified} (${r.decimal}).` }];
      if (r.crop) out.push({ type: 'text', text: `Largest ${i.ratio} crop: ${r.crop.width} x ${r.crop.height} pixels (trims ${r.crop.cutWidth} wide and ${r.crop.cutHeight} high).` });
      out.push({ type: 'table', head: ['Placement', 'Size', 'Same shape as yours'], rows: r.fits.map((p) => [p.label, `${p.w} x ${p.h}`, p.sameShape ? 'Yes' : 'No']) });
      return out;
    },
  },
  {
    slug: 'hook-formulas', title: 'Hook formula generator', short: 'Twenty proven opening lines for video ads, filled in with your product.',
    section: 'Write ad copy', kind: 'browser',
    inputs: [text('product', 'Your product', { required: true, placeholder: 'e.g. a standing desk' }), text('audience', 'Who it is for', { placeholder: 'e.g. remote workers' }),
      text('benefit', 'The result they want', { placeholder: 'e.g. work without back pain' }), text('pain', 'The problem they have', { placeholder: 'e.g. sit hunched all day' })],
    run: (i) => [{ type: 'list', items: B.hookFormulas(i), copy: true }],
  },
  {
    slug: 'headline-formulas', title: 'Headline formula generator', short: 'Twenty ad headline patterns, filled in with your product.',
    section: 'Write ad copy', kind: 'browser',
    inputs: [text('product', 'Your product', { required: true }), text('audience', 'Who it is for'), text('benefit', 'The result they want'), text('pain', 'The problem they have')],
    run: (i) => [{ type: 'list', items: B.headlineFormulas(i), copy: true }],
  },
  {
    slug: 'hashtag-cleaner', title: 'Hashtag cleaner', short: 'Paste messy hashtags. Get a clean, de-duplicated set that fits the platform.',
    section: 'Plan and check', kind: 'browser',
    inputs: [area('text', 'Your hashtags', { required: true, placeholder: '#Fitness #fitness gym, #HomeWorkout!!' }),
      select('platform', 'Platform', opts(['any', 'Any'], ['instagram', 'Instagram (up to 30)'], ['linkedin', 'LinkedIn (3 to 5 works best)'], ['x', 'X (1 or 2 works best)'], ['youtube', 'YouTube (up to 15)']))],
    run: (i) => {
      const r = B.cleanHashtags(i.text, { max: B.HASHTAG_MAX[i.platform] || 0 });
      const out = [{ type: 'text', text: r.text || 'No usable hashtags found.', copy: true }, { type: 'note', text: `${r.tags.length} kept, ${r.removed.length} duplicates or invalid removed.` }];
      if (r.dropped.length) out.push({ type: 'note', text: `Over the limit, left out: ${r.dropped.join(' ')}` });
      return out;
    },
  },
  {
    slug: 'cta-picker', title: 'Call to action picker', short: 'The right button and call to action lines for your ad goal.',
    section: 'Write ad copy', kind: 'browser',
    inputs: [select('goal', 'What should people do?', opts(['sales', 'Buy'], ['leads', 'Get in touch'], ['traffic', 'Visit a page'], ['installs', 'Install an app'], ['bookings', 'Book or visit'], ['signups', 'Sign up'], ['awareness', 'Get to know you']), { required: true })],
    run: (i) => { const c = B.ctaFor(i.goal); return [{ type: 'note', text: 'Buttons to pick in the ad:' }, { type: 'list', items: c.button }, { type: 'note', text: 'Lines for the copy:' }, { type: 'list', items: c.lines, copy: true }]; },
  },
  {
    slug: 'ab-test-calculator', title: 'A/B test calculator', short: 'Is version B really better than A, or is it chance? Find out in one step.',
    section: 'Plan and check', kind: 'browser',
    inputs: [number('aVisitors', 'Version A: people who saw it', { required: true, min: 1 }), number('aConversions', 'Version A: people who acted', { required: true, min: 0 }),
      number('bVisitors', 'Version B: people who saw it', { required: true, min: 1 }), number('bConversions', 'Version B: people who acted', { required: true, min: 0 })],
    run: (i) => {
      const r = B.abTest(i);
      const pct = (x) => (x * 100).toFixed(2) + '%';
      return [{ type: 'table', head: ['', 'Result'], rows: [['Rate A', pct(r.rateA)], ['Rate B', pct(r.rateB)], ['Change from A to B', r.lift == null ? 'n/a' : pct(r.lift)], ['Confidence', pct(r.confidence)]] },
        { type: 'text', text: r.winner ? `Version ${r.winner} wins with at least 95% confidence.` : 'Not enough evidence yet. Keep the test running or show it to more people.' }];
    },
  },
  {
    slug: 'script-timer', title: 'Script timer', short: 'How long your script takes to say out loud, and whether it fits 15, 30 or 60 seconds.',
    section: 'Plan and check', kind: 'browser',
    inputs: [area('text', 'Your script', { required: true }), select('wpm', 'Speaking pace', opts(['150', 'Normal'], ['130', 'Calm'], ['175', 'Fast']))],
    run: (i) => {
      const r = B.scriptTimer(i.text, Number(i.wpm));
      return [{ type: 'note', text: `${r.words} words, about ${r.seconds} seconds.` },
        { type: 'table', head: ['Length', 'Words that fit', 'Your script'], rows: r.fits.map((f) => [`${f.seconds} seconds`, f.wordsAllowed, f.fits ? 'Fits' : 'Too long']) }];
    },
  },
  {
    slug: 'colour-grade', title: 'Colour grade', short: 'Grade any photo with film looks and sliders, right in your browser.',
    section: 'Design and preview', kind: 'browser', live: true,
    inputs: [PHOTO, select('look', 'Look', opts(['natural', 'Natural'], ['warm', 'Warm film'], ['cool', 'Cool and clean'], ['punchy', 'Punchy'], ['soft', 'Soft'], ['vintage', 'Vintage'], ['mono', 'Black and white'])),
      ...B.GRADE_SLIDERS.map((k) => number(k, k[0].toUpperCase() + k.slice(1), { min: ['fade', 'grain', 'vignette'].includes(k) ? 0 : -100, max: 100, default: 0 }))],
    run: async (i) => [{ type: 'canvas', canvas: await B.renderGrade(i), filename: 'graded.png' }],
  },
  {
    slug: 'ad-mockup', title: 'Ad mockup', short: 'See your ad in the Facebook, Instagram or TikTok feed and download a PNG.',
    section: 'Design and preview', kind: 'browser',
    inputs: [image('image', 'Your ad picture'), select('platform', 'Where it runs', opts(['fb-feed', 'Facebook feed'], ['ig-feed', 'Instagram feed'], ['ig-story', 'Instagram story'], ['tiktok', 'TikTok feed'])),
      text('brand', 'Brand name', { required: true }), area('text', 'Primary text'), text('headline', 'Headline'), text('domain', 'Website'),
      select('cta', 'Button', opts(['Learn more'], ['Shop now'], ['Sign up'], ['Download'], ['Book now'], ['Get offer']))],
    run: async (i) => [{ type: 'canvas', canvas: await B.renderMockup(i), filename: 'ad-mockup.png' }],
  },
  {
    slug: 'image-resizer', title: 'Ad image resizer', short: 'Resize a picture to every standard ad and post size. Crop to fill or fit inside.',
    section: 'Design and preview', kind: 'browser',
    inputs: [PHOTO, select('size', 'Size', B.PLACEMENTS.map((p) => ({ value: p.id, label: `${p.label}, ${p.w} x ${p.h}` }))),
      select('fit', 'Fit', opts(['cover', 'Fill the frame (crops edges)'], ['contain', 'Fit inside (adds a border)'])), text('background', 'Border colour', { placeholder: '#ffffff' })],
    run: async (i) => [{ type: 'canvas', canvas: await B.renderResize(i), filename: `resized-${i.size || 'square'}.png` }],
  },
  {
    slug: 'safe-zone-checker', title: 'Safe zone checker', short: 'See which parts of a vertical video the app buttons and captions will cover.',
    section: 'Design and preview', kind: 'browser',
    inputs: [image('image', 'A frame from your video'), select('platform', 'Platform', Object.entries(B.SAFE_ZONES).map(([value, z]) => ({ value, label: z.label })), { required: true })],
    run: async (i) => [{ type: 'canvas', canvas: await B.renderSafeZone(i), filename: 'safe-zone.png' }],
  },
];

const TEXT = [
  {
    slug: 'ad-headline-generator', title: 'Ad headline generator', short: 'Ten ad headlines and ten hooks, each on a different angle.',
    section: 'Write ad copy', kind: 'text', inputs: [PRODUCT, AUDIENCE, text('notes', 'Anything to keep in mind', { placeholder: 'Only what is true.' })],
    run: { system: COPYWRITER, schema: obj({ headlines: { type: 'array', items: obj({ text: S, angle: S }) }, hooks: { type: 'array', items: S } }),
      user: (i) => `Write 10 ad headlines (under 40 characters each, each on a different angle such as benefit, curiosity, proof, urgency, problem) and 10 scroll-stopping opening hooks for video ads.\n${line('Product', i.product)}${line('Audience', i.audience)}${line('Notes', i.notes)}` },
  },
  {
    slug: 'tiktok-script-generator', title: 'TikTok script generator', short: 'Ten hooks and a ready-to-film TikTok ad script, beat by beat.',
    section: 'Write ad copy', kind: 'text',
    inputs: [PRODUCT, AUDIENCE, select('seconds', 'Length', opts(['30', '30 seconds'], ['15', '15 seconds'], ['60', '60 seconds'])), select('style', 'Style', opts(['creator', 'Creator on camera'], ['faceless', 'Faceless voiceover']))],
    run: { system: COPYWRITER + ' You write native TikTok ads that feel like creator content, not commercials.',
      schema: obj({ hooks: { type: 'array', items: S }, script: { type: 'array', items: obj({ time: S, show: S, say: S, onScreen: S }) }, caption: S }),
      user: (i) => `Write 10 hooks, then one ${v(i.seconds) || 30}-second TikTok ad script (${i.style === 'faceless' ? 'faceless, voiceover over product shots' : 'a creator talking to camera'}) built on the strongest hook. Give each beat a time range, what to show, what to say and any on-screen text. End with a clear call to action and a short caption.\n${line('Product', i.product)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'hook-generator', title: 'AI hook generator', short: 'Fifteen opening lines for video ads, written for your product.',
    section: 'Write ad copy', kind: 'text', inputs: [PRODUCT, AUDIENCE],
    run: { system: COPYWRITER, schema: listSchema('hooks', obj({ hook: S, type: S })),
      user: (i) => `Write 15 opening hooks for short video ads, each under 15 words, mixing types: question, bold claim, problem call-out, story opener, demonstration, comparison. Label each with its type.\n${line('Product', i.product)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'ad-angle-miner', title: 'Ad angle miner', short: 'Paste customer reviews or comments. Get ad angles in their words, each with a hook.',
    section: 'Write ad copy', kind: 'text',
    inputs: [area('reviews', 'Customer reviews, comments or survey answers', { required: true }), text('product', 'Your product')],
    run: { system: COPYWRITER + ' You find ad angles in real customer language and quote it faithfully.',
      schema: listSchema('angles', obj({ angle: S, quote: S, hook: S, headline: S })),
      user: (i) => `From the customer text below, find 6 distinct ad angles (desire, fear, objection, surprise, comparison, identity). For each give the angle, a short quote from the text that supports it, a video hook and a headline.\n${line('Product', i.product)}\nCustomer text:\n${v(i.reviews)}` },
  },
  {
    slug: 'ad-copy-variants', title: 'Ad copy variations', short: 'Turn one ad into five versions to test, each with a different angle.',
    section: 'Write ad copy', kind: 'text',
    inputs: [area('copy', 'Your current ad copy', { required: true }), select('platform', 'Platform', opts(['Facebook and Instagram'], ['TikTok'], ['LinkedIn'], ['Google search'], ['X']))],
    run: { system: COPYWRITER, schema: listSchema('variants', obj({ angle: S, primaryText: S, headline: S })),
      user: (i) => `Rewrite this ad for ${v(i.platform) || 'Facebook and Instagram'} as 5 test variants, each on a different angle. Keep every fact from the original and add none. Respect the platform's usual text lengths.\n\nOriginal:\n${v(i.copy)}` },
  },
  {
    slug: 'product-description', title: 'Product description writer', short: 'A clear, persuasive product description for your store, with bullet points.',
    section: 'Write ad copy', kind: 'text',
    inputs: [PRODUCT, AUDIENCE, select('tone', 'Tone', opts(['friendly', 'Friendly'], ['premium', 'Premium'], ['playful', 'Playful'], ['technical', 'Technical']))],
    run: { system: COPYWRITER, schema: obj({ title: S, description: S, bullets: { type: 'array', items: S } }),
      user: (i) => `Write a product page title, a 2 short paragraph description and 5 benefit-led bullet points in a ${v(i.tone) || 'friendly'} tone.\n${line('Product', i.product)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'email-subject-lines', title: 'Email subject line generator', short: 'Fifteen subject lines and preview texts that get emails opened.',
    section: 'Write ad copy', kind: 'text',
    inputs: [area('topic', 'What the email is about', { required: true }), AUDIENCE],
    run: { system: COPYWRITER + ' You write email subject lines that are honest, short and specific. No spam words, no all caps.',
      schema: listSchema('subjects', obj({ subject: S, preview: S })),
      user: (i) => `Write 15 email subject lines (under 50 characters) each with a preview text (under 90 characters). Mix curiosity, benefit, question, personal and direct styles.\n${line('Email topic', i.topic)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'caption-writer', title: 'Social caption writer', short: 'Captions for Instagram, TikTok, LinkedIn and more, in your voice.',
    section: 'Write ad copy', kind: 'text',
    inputs: [area('post', 'What the post shows or says', { required: true }), select('platform', 'Platform', opts(['Instagram'], ['TikTok'], ['LinkedIn'], ['Facebook'], ['X'])), text('voice', 'Your voice', { placeholder: 'e.g. warm and witty' })],
    run: { system: COPYWRITER + ' For organic social posts you may suggest a few relevant hashtags at the end.',
      schema: listSchema('captions', S),
      user: (i) => `Write 5 ${v(i.platform) || 'Instagram'} captions for this post, each a different length and style, ready to paste.\n${line('Post', i.post)}${line('Voice', i.voice)}` },
  },
  {
    slug: 'ad-score', title: 'Ad copy score', short: 'Score your ad copy, see what works, and get the one fix that matters most.',
    section: 'Plan and check', kind: 'text',
    inputs: [area('copy', 'Your ad copy', { required: true }), text('goal', 'What the ad should achieve', { placeholder: 'e.g. sales from first-time buyers' })],
    run: { system: 'You are a strict, fair performance-marketing reviewer. Judge clarity, hook strength, specificity, proof, call to action and fit for the goal. Be concrete. Also flag wording that ad platforms commonly reject, such as personal attributes, unrealistic claims or before-and-after promises.',
      schema: obj({ score: { type: 'number' }, verdict: S, strengths: { type: 'array', items: S }, weaknesses: { type: 'array', items: S }, topFix: S, policyFlags: { type: 'array', items: S }, rewrite: S }),
      user: (i) => `Score this ad from 0 to 100 and review it.\n${line('Goal', i.goal)}\nAd copy:\n${v(i.copy)}` },
  },
  {
    slug: 'brand-voice-guide', title: 'Brand voice guide', short: 'A one-page brand voice guide with do and do not examples.',
    section: 'Plan and check', kind: 'text',
    inputs: [area('about', 'About your brand', { required: true, placeholder: 'What you sell, who to, and how you want to sound.' }), area('sample', 'A sample of your writing', { placeholder: 'Optional. A post, an email or your homepage text.' })],
    run: { system: 'You are a brand strategist. Write practical guidance a new copywriter could follow on day one.',
      schema: obj({ summary: S, traits: { type: 'array', items: obj({ trait: S, meaning: S }) }, doSay: { type: 'array', items: S }, dontSay: { type: 'array', items: S }, wordsToUse: { type: 'array', items: S }, wordsToAvoid: { type: 'array', items: S } }),
      user: (i) => `Write a brand voice guide: a one-sentence summary, 4 voice traits with what each means, 5 example lines to say, 5 to avoid, and word lists.\n${line('Brand', i.about)}${line('Writing sample', i.sample)}` },
  },
  {
    slug: 'google-search-ad-copy', title: 'Google search ad writer', short: 'Fifteen headlines and four descriptions for a responsive search ad, within the limits.',
    section: 'Write ad copy', kind: 'text', inputs: [PRODUCT, text('keyword', 'Main keyword', { placeholder: 'e.g. standing desk for small spaces' })],
    run: { system: COPYWRITER + ' Search ad headlines are at most 30 characters and descriptions at most 90 characters, counted strictly.',
      schema: obj({ headlines: { type: 'array', items: S }, descriptions: { type: 'array', items: S } }),
      user: (i) => `Write 15 headlines (max 30 characters each, include the keyword in at least 3) and 4 descriptions (max 90 characters each) for a responsive search ad.\n${line('Product', i.product)}${line('Keyword', i.keyword)}` },
  },
  {
    slug: 'youtube-title-generator', title: 'YouTube title generator', short: 'Ten click-worthy titles and thumbnail text ideas for your video.',
    section: 'Write ad copy', kind: 'text', inputs: [area('video', 'What the video is about', { required: true }), AUDIENCE],
    run: { system: 'You write YouTube titles that earn clicks honestly: specific, curious, under 70 characters, never misleading.',
      schema: listSchema('titles', obj({ title: S, thumbnailText: S })),
      user: (i) => `Write 10 titles, each with 2 to 4 words of thumbnail text that adds to the title rather than repeating it.\n${line('Video', i.video)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'objection-handler', title: 'Objection handler', short: 'The doubts stopping people from buying, and an ad line that answers each one.',
    section: 'Write ad copy', kind: 'text', inputs: [PRODUCT, AUDIENCE],
    run: { system: COPYWRITER, schema: listSchema('objections', obj({ objection: S, answer: S, adLine: S })),
      user: (i) => `List the 8 most likely objections a buyer has about this product (price, trust, fit, effort, timing, and so on), an honest answer to each, and a one-line ad hook that addresses it. Use only facts given.\n${line('Product', i.product)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'carousel-writer', title: 'Carousel post writer', short: 'The text for every slide of a swipeable carousel post.',
    section: 'Write ad copy', kind: 'text',
    inputs: [area('topic', 'Topic', { required: true }), select('slides', 'Slides', opts(['7'], ['5'], ['10'])), AUDIENCE],
    run: { system: 'You write educational carousel posts that people save and share. Short lines, one idea per slide, a strong first slide and a clear last slide.',
      schema: obj({ slides: { type: 'array', items: obj({ heading: S, body: S }) }, caption: S }),
      user: (i) => `Write a ${v(i.slides) || 7}-slide carousel. Slide 1 is the hook, the last slide is the call to action. Under 25 words per slide.\n${line('Topic', i.topic)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'ugc-creator-brief', title: 'UGC creator brief', short: 'A clear brief to send a creator: the hook, the talking points and the shots.',
    section: 'Plan and check', kind: 'text', inputs: [PRODUCT, AUDIENCE, select('seconds', 'Length', opts(['30', '30 seconds'], ['15', '15 seconds'], ['60', '60 seconds']))],
    run: { system: 'You write creator briefs for user-generated video ads. Leave room for the creator to be natural; never script every word.',
      schema: obj({ goal: S, hookOptions: { type: 'array', items: S }, talkingPoints: { type: 'array', items: S }, shots: { type: 'array', items: S }, mustInclude: { type: 'array', items: S }, avoid: { type: 'array', items: S }, callToAction: S }),
      user: (i) => `Write a brief for a ${v(i.seconds) || 30}-second creator video ad.\n${line('Product', i.product)}${line('Audience', i.audience)}` },
  },
  {
    slug: 'explainer-script', title: 'Explainer video script', short: 'A narrated explainer script with a scene list, from a topic or an idea.',
    section: 'Write ad copy', kind: 'text', inputs: [area('topic', 'Topic or idea', { required: true }), AUDIENCE, select('seconds', 'Length', opts(['60', 'About a minute'], ['30', '30 seconds'], ['120', 'About two minutes']))],
    run: { system: 'You write clear explainer scripts: one idea at a time, plain words, a picture for every line.',
      schema: obj({ title: S, scenes: { type: 'array', items: obj({ narration: S, visual: S }) } }),
      user: (i) => `Write a narrated explainer of about ${v(i.seconds) || 60} seconds (about 150 spoken words per minute). For each scene give the narration and what is on screen.\n${line('Topic', i.topic)}${line('Audience', i.audience)}` },
  },
];

const KEEP = 'Keep the product exactly as in the reference photo: same shape, colours, label and text, no changes to the packaging.';
const LIKENESS = 'Keep the person recognisable: same face, skin tone and features as the reference photo.';
const one = (i) => [i.image].filter(Boolean);
const effect = (slug, title, short, section, prompt, o = {}) => ({
  slug, title, short, section, kind: 'image',
  inputs: [o.input || PHOTO, ...(o.inputs || []), ...(o.aspect === false ? [] : [ASPECT]), EXTRA],
  run: { prompt: (i) => prompt(i) + extra(i), aspect: (i) => v(i.aspect) || o.defaultAspect || '1:1', refs: o.refs || one },
});

const IMAGE = [
  effect('product-photoshoot', 'Product photoshoot', 'Studio and lifestyle photos of your product from one picture.', 'Product photos',
    (i) => `A professional product photograph of the product from the reference photo, ${({ studio: 'on a clean seamless studio backdrop with soft, even light', kitchen: 'on a bright kitchen counter in natural morning light', bathroom: 'on a marble bathroom shelf with soft daylight', outdoors: 'outdoors on a natural surface in golden-hour light', desk: 'on a tidy modern desk with soft window light', podium: 'on a minimal sculptural podium with dramatic studio light' })[i.scene] || 'on a clean seamless studio backdrop'}. Sharp focus, realistic shadows and reflections, commercial quality. ${KEEP}`,
    { input: PRODUCT_PHOTO, inputs: [select('scene', 'Scene', opts(['studio', 'Studio'], ['kitchen', 'Kitchen'], ['bathroom', 'Bathroom'], ['outdoors', 'Outdoors'], ['desk', 'Desk'], ['podium', 'Podium']))] }),
  effect('background-replace', 'Background replace', 'Put your product or photo on any background you describe.', 'Product photos',
    (i) => `Keep the main subject of the reference photo exactly as it is and replace only the background with: ${v(i.background) || 'a clean light grey studio backdrop'}. Match the lighting, shadows and perspective so it looks like one real photo.`,
    { inputs: [text('background', 'New background', { required: true, placeholder: 'e.g. a sunny beach at noon' })] }),
  effect('expand-image', 'Expand image', 'Make any picture wider or taller. The new edges are filled in to match.', 'Product photos',
    (i) => `Extend the reference image outward to the new shape, keeping the original content unchanged in the centre and filling the new area seamlessly with matching scenery${v(i.beyond) ? ': ' + v(i.beyond) : ''}.`,
    { inputs: [text('beyond', 'What is beyond the edges?', { placeholder: 'e.g. more of the beach and a clear sky' })], defaultAspect: '16:9' }),
  effect('relight', 'Relight a photo', 'Change where the light comes from, its colour and its strength.', 'Product photos',
    (i) => `Relight the reference photo with ${v(i.strength) || 'medium'} ${v(i.colour) || 'warm'} light coming from ${v(i.direction) || 'the left'}. Keep everything else in the photo the same.`,
    { inputs: [select('direction', 'Light from', opts(['the left', 'The left'], ['the right', 'The right'], ['the front', 'The front'], ['above', 'Above'], ['behind', 'Behind'])),
      select('colour', 'Light colour', opts(['warm', 'Warm'], ['clean white', 'Clean white'], ['golden hour', 'Golden hour'], ['cool daylight', 'Cool daylight'], ['neon pink and blue', 'Neon'])),
      select('strength', 'Strength', opts(['medium', 'Medium'], ['soft', 'Soft'], ['dramatic', 'Dramatic']))] }),
  effect('product-angles', 'Product angles', 'A new angle of your product from one photo: side, back, top and more.', 'Product photos',
    (i) => `The same product from the reference photo, seen from ${v(i.angle) || 'the side'}, on a plain light studio background with soft light. ${KEEP}`,
    { input: PRODUCT_PHOTO, inputs: [select('angle', 'Angle', opts(['the side', 'Side'], ['the back', 'Back'], ['directly above', 'Top down'], ['a low three-quarter angle', 'Low three-quarter'], ['very close up', 'Close-up detail']))] }),
  effect('packshot', 'Packshot', 'A polished hero shot of your product to close an ad.', 'Product photos',
    () => `A polished hero packshot of the product from the reference photo, centred, on a smooth gradient backdrop with a soft reflection beneath it and crisp rim light. Premium advertising style. ${KEEP}`,
    { input: PRODUCT_PHOTO }),
  effect('giant-product', 'Giant product', 'Your product as big as a skyscraper, seen from the sky.', 'Product photos',
    () => `An aerial photo of a city where the product from the reference photo stands as tall as a skyscraper among the buildings, realistic scale, shadows and haze. ${KEEP}`,
    { input: PRODUCT_PHOTO, defaultAspect: '9:16' }),
  effect('billboard-ad', 'Billboard ad', 'Your product on a giant billboard in a busy city.', 'Product photos',
    (i) => `A realistic street-level photo of a huge billboard in a busy city at dusk. The billboard shows the product from the reference photo${v(i.headline) ? ` with the headline "${v(i.headline)}" in bold clean type` : ''}. ${KEEP}`,
    { input: PRODUCT_PHOTO, inputs: [text('headline', 'Billboard headline', { placeholder: 'Optional. Printed exactly.' })], defaultAspect: '16:9' }),
  effect('thumbnail-maker', 'Thumbnail maker', 'A click-worthy YouTube or Shorts thumbnail from your photo and headline.', 'Design and preview',
    (i) => `A bold, high-contrast video thumbnail built around the subject of the reference photo, with the text "${v(i.headline)}" in large, thick, easy-to-read letters. Clean composition, one clear focal point, bright colours.`,
    { inputs: [text('headline', 'Thumbnail text', { required: true, placeholder: 'Three to five words' })], defaultAspect: '16:9' }),
  effect('ai-headshot', 'AI headshot', 'A professional headshot from one selfie.', 'Fun photo effects',
    (i) => `A professional corporate headshot of the person in the reference photo, ${v(i.style) || 'in a navy blazer against a plain light grey backdrop'}, soft studio lighting, shallow depth of field, head and shoulders. ${LIKENESS}`,
    { inputs: [select('style', 'Style', opts(['in a navy blazer against a plain light grey backdrop', 'Corporate'], ['in a casual knit sweater in a bright modern office', 'Relaxed'], ['in smart black clothes against a dark backdrop', 'Dramatic']))], defaultAspect: '4:5' }),
  effect('plushie', 'Plushie', 'Turn anyone or anything into a cute handmade plush toy.', 'Fun photo effects',
    () => 'The subject of the reference photo remade as a cute handmade plush toy with soft fabric, visible stitching and button details, sitting on a bed in soft daylight. Keep its key colours and features recognisable.'),
  effect('3d-figure', '3D figure', 'Turn a photo into a collectible figure on a designer desk.', 'Fun photo effects',
    () => 'The subject of the reference photo as a detailed collectible vinyl figure standing on a round base on a designer desk, with its retail box beside it showing the same figure. Realistic product photography. Keep the subject recognisable.'),
  effect('comic-book', 'Comic book', 'You as the hero of a four-panel comic page.', 'Fun photo effects',
    (i) => `A four-panel comic book page starring the person from the reference photo as the hero${v(i.story) ? `, telling this story: ${v(i.story)}` : ''}. Bold ink lines, halftone shading, speech bubbles with short readable text. ${LIKENESS}`,
    { inputs: [text('story', 'The story', { placeholder: 'Optional. e.g. saves the office coffee machine' })], defaultAspect: '4:5' }),
  effect('pixel-game', 'Pixel game', 'You as a 16-bit character in a retro platform game.', 'Fun photo effects',
    () => 'The person from the reference photo as a 16-bit pixel art character in a retro side-scrolling platform game level, with coins, platforms and a score bar. Keep their hair, clothes and colours recognisable.'),
  effect('renaissance-painting', 'Renaissance painting', 'You as an old-master painting in a museum gallery.', 'Fun photo effects',
    () => `The person from the reference photo painted as a Renaissance oil portrait in an ornate gold frame, hanging in a museum gallery. Rich colours, visible brushwork, period clothing. ${LIKENESS}`,
    { defaultAspect: '4:5' }),
];

const clip = (slug, title, short, prompt, o = {}) => ({
  slug, title, short, section: 'Video', kind: 'video',
  inputs: [o.input || PHOTO, ...(o.inputs || []), VASPECT, EXTRA],
  run: { prompt: (i) => prompt(i) + extra(i), refImage: (i) => i.image, durationSeconds: o.seconds || 5, aspect: (i) => v(i.aspect) || '9:16' },
});

const VIDEO = [
  clip('camera-motion', 'Camera motion', 'A pro camera move around any photo: orbit, push in, crane up.',
    (i) => `Starting from this exact image, the camera performs a smooth, cinematic ${v(i.move) || 'slow push in'}. The scene and subject stay consistent; only the camera moves.`,
    { inputs: [select('move', 'Camera move', opts(['slow push in', 'Push in'], ['orbit around the subject', 'Orbit'], ['crane up and over the scene', 'Crane up'], ['dolly out to reveal the scene', 'Pull back'], ['slow pan from left to right', 'Pan']))] }),
  clip('3d-rotation', '3D rotation', 'Your product spinning a full turn, as a clip.',
    () => `The product from this image rotates smoothly through a full 360 degree turn on a turntable, centred, even studio light, clean background. ${KEEP}`, { input: PRODUCT_PHOTO }),
  clip('product-reveal', 'Product reveal', 'A dramatic reveal of your product for the start or end of an ad.',
    (i) => `A dramatic product reveal: ${({ light: 'the scene starts dark and a sweep of light reveals the product', smoke: 'the product emerges as soft smoke clears', fabric: 'a silk cloth slides away to reveal the product' })[i.style] || 'the scene starts dark and a sweep of light reveals the product'}. End on a clean hero frame of the product. ${KEEP}`,
    { input: PRODUCT_PHOTO, inputs: [select('style', 'Reveal', opts(['light', 'Light sweep'], ['smoke', 'Smoke clears'], ['fabric', 'Cloth pulled away']))] }),
  clip('bullet-time', 'Bullet time', 'Your product frozen mid-air while the camera sweeps around it.',
    () => `The product from this image hangs frozen in mid-air, with a few small particles frozen around it, while the camera sweeps smoothly around it in a bullet-time move. ${KEEP}`, { input: PRODUCT_PHOTO }),
  clip('animate-photo', 'Animate a photo', 'Bring any photo to life with natural, gentle motion.',
    (i) => `Bring this photo to life with natural, subtle motion${v(i.motion) ? ': ' + v(i.motion) : ' that suits the scene, such as moving hair, light, water or leaves'}. Keep the framing and subject as they are.`,
    { inputs: [text('motion', 'What should move?', { placeholder: 'Optional. e.g. steam rises from the coffee' })] }),
  clip('earth-zoom', 'Earth zoom', 'The camera shoots up from your photo to the clouds and out into space.',
    () => 'Starting on this exact image, the camera rises straight up, faster and faster, through the clouds and out into space until the whole Earth is visible. One continuous shot.'),
];

export const TOOLS = [...BROWSER, ...TEXT, ...IMAGE, ...VIDEO];
export const toolBySlug = (slug) => TOOLS.find((t) => t.slug === slug) || null;

export function publicCatalog() {
  return TOOLS.map(({ slug, title, short, section, kind, inputs, run }) => ({
    slug, title, short, section, kind,
    inputs: inputs.map((x) => ({ ...x })),
    ...(kind === 'video' ? { durationSeconds: run.durationSeconds } : {}),
  }));
}
