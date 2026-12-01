
export const KINDS = Object.freeze({
  landing: 'a one-page landing site for a product, service or business, with a sign-up form',
  waitlist: 'a waitlist page for something not launched yet: one promise, one email form',
  app: 'a small web app with accounts (sign up / sign in), a private dashboard backed by the site database, and a landing page',
});
export const SECTION_TYPES = Object.freeze(['features', 'steps', 'faq', 'pricing', 'text', 'cta']);

export const SITE_SPEC_SCHEMA = Object.freeze({
  type: 'object',
  additionalProperties: false,
  required: ['name', 'tagline', 'description', 'palette', 'hero', 'sections', 'signup', 'seo'],
  properties: {
    name: { type: 'string', description: 'The brand or product name, as the user gave it.' },
    tagline: { type: 'string', description: 'Six to ten words: what it is and for whom.' },
    description: { type: 'string', description: 'One or two plain sentences on what the visitor gets.' },
    palette: {
      type: 'object', additionalProperties: false, required: ['accent', 'background', 'text'],
      properties: {
        accent: { type: 'string', description: 'A #rrggbb accent colour that suits the brand.' },
        background: { type: 'string', description: 'A #rrggbb page background (light unless the brand is clearly dark).' },
        text: { type: 'string', description: 'A #rrggbb body text colour with strong contrast on the background.' },
      },
    },
    font: { type: 'string', enum: ['sans', 'serif', 'rounded', 'mono'] },
    hero: {
      type: 'object', additionalProperties: false, required: ['headline', 'subheadline', 'cta'],
      properties: {
        headline: { type: 'string', description: 'The main promise, at most 10 words.' },
        subheadline: { type: 'string', description: 'One sentence that makes the promise concrete.' },
        cta: { type: 'string', description: 'The button label, 2-4 words.' },
        imagePrompt: { type: 'string', description: 'A prompt for one hero image (a photo or illustration of the product in use). No text in the image.' },
      },
    },
    sections: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['type', 'title', 'items'],
        properties: {
          type: { type: 'string', enum: SECTION_TYPES },
          title: { type: 'string' },
          intro: { type: 'string' },
          items: {
            type: 'array',
            items: {
              type: 'object', additionalProperties: false, required: ['title', 'body'],
              properties: { title: { type: 'string' }, body: { type: 'string' }, price: { type: 'string' } },
            },
          },
        },
      },
    },
    signup: {
      type: 'object', additionalProperties: false, required: ['title', 'button', 'success'],
      properties: { title: { type: 'string' }, button: { type: 'string' }, success: { type: 'string' } },
    },
    seo: {
      type: 'object', additionalProperties: false, required: ['title', 'description'],
      properties: { title: { type: 'string', description: '30-60 characters.' }, description: { type: 'string', description: '70-160 characters.' } },
    },
    app: {
      type: 'object', additionalProperties: false,
      properties: {
        itemName: { type: 'string', description: 'What the signed-in user keeps a list of (e.g. "note", "workout", "client").' },
        dashboardTitle: { type: 'string' },
        welcomeEmailSubject: { type: 'string' },
        welcomeEmailBody: { type: 'string' },
      },
    },
  },
});

export const SYSTEM_PROMPT = `You write the content of a website. You return ONE JSON object that matches the schema; the page layout, styles and code are built from it by templates, so write words, not HTML.

Rules:
- Use only facts the user gave you. Never invent customer reviews, testimonials, ratings, logos of customers, user counts, awards, press mentions or statistics.
- Include a pricing section only if the user gave prices, and use exactly those prices.
- Plain, specific language a customer would use. Short sentences. No filler ("unlock", "revolutionize", "seamless", "elevate").
- 3 to 5 sections. Features: 3 to 6 items, each title 2-5 words and body one sentence. FAQ: 3 to 6 real questions a buyer would ask.
- The hero headline is the main promise in at most 10 words.
- The seo title is 30-60 characters and the seo description 70-160 characters.
- Colours are #rrggbb with readable contrast.
- Write in the language of the user's request.`;

/** The user message for one site. */
export function userPrompt({ prompt, kind = 'landing', brand = null }) {
  const lines = [`Kind of site: ${kind} (${KINDS[kind] || KINDS.landing}).`, '', 'What the user asked for:', String(prompt || '').trim()];
  if (brand && typeof brand === 'object') {
    const facts = Object.entries(brand).filter(([, v]) => v != null && v !== '' && typeof v !== 'object').map(([k, v]) => `- ${k}: ${String(v).slice(0, 500)}`);
    if (facts.length) lines.push('', 'Brand facts you may use:', ...facts);
  }
  if (kind === 'app') lines.push('', 'Fill `app`: the one kind of item a signed-in user keeps (itemName), the dashboard title, and a short welcome email.');
  return lines.join('\n');
}
