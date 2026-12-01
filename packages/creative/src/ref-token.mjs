export const refToken = (kind, n) => `{ref:${kind}:${n}}`;
export const imageRef = (n) => refToken('image', n);
export const videoRef = (n) => refToken('video', n);
export const elementRef = (n) => refToken('element', n);

const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const STYLES = { plain: (kind, n) => `reference ${kind} ${n}`, positional: (kind, n) => `${cap(kind)} ${n}` };

/**
 * The prompt a provider receives. The `@hermoso/core` facade (`rendersRefs`) renders the tokens itself, in the
 * syntax of whichever adapter serves the call; any other provider object gets them rendered here with its own
 * `refSyntax` (a style name or (kind, n) => string), else as plain words.
 */
export function promptFor(provider, prompt) {
  if (typeof prompt !== 'string' || !prompt.includes('{ref:') || provider?.rendersRefs) return prompt;
  const style = provider?.refSyntax;
  const fn = typeof style === 'function' ? style : (STYLES[style] || STYLES.plain);
  return prompt.replace(/\{ref:(image|video|audio|element):(\d+)\}/g, (_, kind, n) => fn(kind, Number(n)));
}
