
export const TOOL_ASKS = Object.freeze({
  render_ad: ['make a video ad for my brand', 'make me an ad for this product', 'make a ugc video ad with a person holding my product', 'create a tiktok ad or reel for my business', 'make a commercial for my company', 'i need an advert for my gym'],
  generate_image: ['make an image ad for my product', 'make me an ad for this product', 'create a social media graphic', 'design a poster or flyer for my business', 'make a product photo', 'i need an advert for my gym'],
  make_static_ads: ['make 10 static ads for my store', 'make a batch of image ads to test', 'give me lots of ad variations for my products'],
  click_to_ad: ['turn this product link into a video ad', 'make an ad from my shopify or amazon product page', 'make a video ad from this url'],
  clone_video: ['remake this tiktok for my brand', 'copy this viral video for my business', 'recreate this reel with my product', 'make a video like this one'],
  clone_static: ['copy this ad layout with my product', 'recreate this competitor image ad for my brand', 'make an ad like this one'],
  make_thumbnail: ['make a youtube thumbnail', 'design a cover for my video'],
  add_subtitles: ['add captions to this video', 'put subtitles on my reel'],
  clip_video: ['cut this podcast into shorts', 'turn a long video into clips', 'find the best moments in this webinar'],
  edit_video: ['replace the object in this video with my product', 'change something in this video', 'swap the cup in the clip'],
  edit_image: ['make the headline on this image bigger', 'change the text in this picture', 'remove a person from this photo', 'put our logo on this image'],
  cut_out_background: ['remove the background from my product photo', 'make the background transparent'],
  repurpose_video: ['resize this video for stories and youtube', 'make every size of this video', 'turn this horizontal video vertical', 'convert this landscape video to 9:16'],
  dub_video: ['translate my video into spanish', 'make this video speak another language'],
  localize_ad: ['translate this image ad into german'],
  resize_ad: ['resize this image ad for stories'],
  generate_voice: ['read this script with a natural voice', 'make a voiceover'],
  write_video_ad_script: ['write a script for a 30 second video ad', 'write me a tiktok script'],
  write_hooks_and_headlines: ['write hooks for my ad', 'give me headlines and opening lines for my product'],
  score_ad: ['rate my ad before i spend money', 'is this ad any good', 'which of these ads will do better'],
  check_ad_policy: ['will this ad get rejected by facebook', 'why was my ad rejected', 'is this ad copy allowed'],
  find_competitors: ['who are my competitors', 'which brands compete with my company'],
  pull_competitor_ads: ['what ads is nike running right now', 'show me the ads this brand is running', "what ads are my competitors running", 'spy on a competitor ads', 'show me what this brand is advertising'],
  competitor_teardown: ['how does my competitor advertise', 'what is their ad strategy'],
  research_ads: ['which ads work best in my industry', 'find winning ads in skincare', 'show me the best ads for coffee brands', 'search the facebook ad library for protein powder ads', 'find the longest running ads for dog food'],
  search_meta_ads: ['search the facebook ad library for a keyword', 'look up ads in the meta ad library'],
  mine_angles: ['what are my customers complaining about', 'what do people say about products like mine', 'find pain points for my ad copy', 'what do buyers hate about protein bars'],
  find_proven_formats: ['what video formats are working right now', 'what is trending in my niche'],
  find_creators: ['find influencers for my skincare brand', 'find ugc creators in my niche', 'who should i partner with on tiktok'],
  schedule_post: ['schedule this to instagram tomorrow at 9', 'schedule my posts', 'post this later on every channel', 'queue this post for monday'],
  schedule_posts: ['schedule a week of posts at once', 'schedule all of these posts'],
  reschedule_post: ['move a scheduled post', 'change the time of my scheduled post', 'edit a post that is still queued'],
  get_job: ['is my video ready', 'is my image done yet', 'check on my render'],
  plan_week: ['make a content calendar for my bakery', 'plan a week of social media posts', 'give me post ideas for next week and schedule them', 'plan next month of instagram posts for my cafe'],
  post_to_meta: ['post this to instagram now', 'share this on facebook', 'publish a reel', 'post this to threads'],
  post_to_tiktok: ['post this video to tiktok', 'upload this to tiktok'],
  post_to_youtube: ['upload this video to youtube', 'post a youtube short'],
  post_to_linkedin: ['post this on linkedin'],
  post_to_x: ['tweet this', 'post this on x'],
  list_inbox: ['reply to my instagram comments', 'do i have any unanswered messages', 'show me new comments and dms', 'what do i need to answer today'],
  reply_to_inbox_item: ['answer this comment', 'reply to my customer messages'],
  save_dm_automation: ['send a dm to everyone who comments a word', 'auto reply to instagram comments with a link', 'comment to dm automation'],
  analyze_campaigns: ['where am i wasting ad spend', 'which campaigns should i scale or pause', 'what is my roas across google and meta', 'how are my ads doing', 'why are my ads not working', 'fix my ads', 'which campaign should i turn off', 'my ads are losing money'],
  meta_insights: ['how are my facebook ads doing', 'how much did i spend on instagram ads this week', 'what is my cost per lead on meta ads'],
  google_ads_report: ['how are my google ads doing', 'which google keywords cost the most'],
  create_meta_campaign: ['launch a facebook ad campaign for my store', 'run instagram ads for my business', 'start advertising on facebook'],
  create_google_ads_campaign: ['create a google search campaign', 'run google ads for my business', 'advertise on google'],
  create_openai_ads_campaign: ['run ads in chatgpt', 'advertise my business inside chatgpt'],
  install_tracking_tag: ['put the meta pixel on my website', 'install a tracking pixel on my site', 'track conversions on my website'],
  post_performance: ['which of my posts did best last month', 'what content works for my account', 'which post got the most views', 'what was my best performing tiktok'],
  posting_insights: ['when is the best time to post on instagram', 'how often should i post', 'how many followers did i gain', 'is my account growing'],
  analytics_report: ['where is my website traffic coming from', 'how many people visited my site', 'which page converts best'],
  hermoso_tag_report: ['which channel brings me sales', 'where do my leads and revenue come from'],
  ai_search_visibility: ['is chatgpt recommending my shop', 'does my brand show up in perplexity answers', 'what does ai say about my business', 'how do i get recommended by chatgpt', 'check my visibility in ai search'],
  audit_url: ['why is my website not ranking on google', 'do an seo audit of my homepage', 'check my site for seo problems', 'what should i fix on this page'],
  search_console_performance: ['what do people search before finding my site', 'which keywords do i rank for on google', 'how is my site doing on google search'],
  seo_keyword_research: ['find low competition keywords for my blog', 'what keywords should i target', 'what should i write about to rank'],
  write_and_publish_seo_post: ['write a blog post that ranks', 'write an seo article and publish it to wordpress'],
  generate_llms_txt_and_schema: ['create an llms.txt for my site', 'add schema markup to my website'],
  submit_indexnow: ['get my new page indexed faster'],
  publish_page: ['put my website online', 'publish this landing page', 'host the site you just made', 'make a landing page live'],
  start_business: ['i built an app help me launch it', 'help me start a business from an idea', 'how do i get my first customers', 'launch my product', 'i vibe coded a saas how do i market it'],
  find_domain: ['buy a domain for my business', 'is this domain name available', 'find a domain name'],
  find_leads: ['find companies that need my service', 'find me new clients', 'get leads for my agency'],
  search_companies: ['find plumbers in austin to email', 'make a list of companies in my city to contact', 'find dentists to sell to', 'get me a list of restaurants in miami i can pitch'],
  save_email_sequence: ['set up an outreach email sequence to agencies', 'write follow up emails that stop when they reply', 'send an email campaign to my prospects'],
  create_creator_campaign: ['start an affiliate program for my store', 'pay creators per view to post about my app', 'run a ugc or clipping campaign', 'pay affiliates a commission on sales'],
});

const STOP = new Set('a an the my our your to for of in on at and or i me we us you with from is are was am be it its this that these those please can could would should want need some any all do does did how what which who when where why so just now right new make made create give get let about if then than have has had will into up out them their there here get help'.split(' '));
const SAME = Object.freeze({ fb: 'facebook', ig: 'instagram', insta: 'instagram', yt: 'youtube', tt: 'tiktok', twitter: 'x', tweet: 'x', linkedin: 'linkedin', shop: 'business', store: 'business', company: 'business', brand: 'business', startup: 'business',
  picture: 'image', photo: 'image', pic: 'image', graphic: 'image', advert: 'ad', advertisement: 'ad', commercial: 'ad', creative: 'ad', advertise: 'ad', advertising: 'ad', clip: 'video', reel: 'video', short: 'video', film: 'video', movie: 'video', footage: 'video',
  website: 'site', homepage: 'site', webpage: 'site', page: 'site', url: 'link', caption: 'subtitle', subtitles: 'subtitle', captions: 'subtitle', influencer: 'creator', ambassador: 'creator', rival: 'competitor', competition: 'competitor', competing: 'competitor', compete: 'competitor',
  article: 'blog', blogpost: 'blog', message: 'dm', inbox: 'dm', performing: 'doing', perform: 'doing', going: 'doing', publish: 'post', share: 'post', upload: 'post', recreate: 'remake', copy: 'remake', clone: 'remake', imitate: 'remake', customer: 'client', prospect: 'lead',
  ranking: 'rank', ranked: 'rank', recommended: 'recommend', recommending: 'recommend', recommendation: 'recommend', mention: 'recommend', mentioned: 'recommend', suggest: 'recommend', week: 'week', weekly: 'week', answer: 'answer', respond: 'reply', halt: 'pause', stop: 'pause', kill: 'pause', budget: 'spend', money: 'spend', gemini: 'chatgpt', perplexity: 'chatgpt', claude: 'chatgpt', ai: 'ai', translated: 'translate', translation: 'translate', vertical: 'resize', crop: 'resize' });
const stem = (w) => { let x = w; if (x.length > 4 && x.endsWith('ies')) x = x.slice(0, -3) + 'y'; else if (x.length > 3 && x.endsWith('s') && !x.endsWith('ss')) x = x.slice(0, -1); return x; };
const wordOf = (raw) => { const a = SAME[raw] || raw, b = stem(a), c = SAME[b] || b; if (c.length > 5 && c.endsWith('ing')) { const d = c.slice(0, -3); return SAME[d] || SAME[d + 'e'] || d; } return c; };
export const askWords = (text) => new Set(String(text || '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/'s\b|’s\b/g, '').split(/[^a-z0-9.]+/).map((w) => w.replace(/^\.+|\.+$/g, '')).filter((w) => w && !STOP.has(w)).map(wordOf).filter((w) => w && !STOP.has(w)));

const INDEX = (() => {
  const tools = new Map(), df = new Map(); let n = 0;
  for (const [tool, asks] of Object.entries(TOOL_ASKS)) {
    const sets = asks.map(askWords); tools.set(tool, sets);
    for (const s of sets) { n++; for (const w of s) df.set(w, (df.get(w) || 0) + 1); }
  }
  const idf = (w) => Math.log(1 + n / (df.get(w) || 0.5));
  const sum = (s) => { let t = 0; for (const w of s) t += df.has(w) ? idf(w) : 1.5; return t; };
  return { tools, idf, sum };
})();
const ASK_FLOOR = 0.42, ASK_POINTS = 16;
const _asked = new Map();
export function askScore(tool, query) {
  const asks = INDEX.tools.get(tool); if (!asks) return 0;
  const key = String(query || '').slice(0, 400);
  let q = _asked.get(key);
  if (!q) { const words = askWords(key); q = { words, total: INDEX.sum(words) }; if (_asked.size >= 256) _asked.clear(); _asked.set(key, q); }
  if (q.words.size < 2) return q.words.size && /\S\s+\S+\s+\S/.test(key) && asks.some((a) => a.size === 1 && q.words.has([...a][0])) ? ASK_POINTS : 0;
  let best = 0;
  for (const a of asks) {
    let shared = 0, count = 0; for (const w of a) if (q.words.has(w)) { shared += INDEX.idf(w); count++; }
    if (count < 2) continue;
    best = Math.max(best, shared / Math.sqrt(q.total * INDEX.sum(a)));
  }
  return best >= ASK_FLOOR ? ASK_POINTS * best : 0;
}
