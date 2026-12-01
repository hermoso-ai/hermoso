
const NUM_WORD = { 0: 'zero', 1: 'one', 2: 'two', 3: 'three', 4: 'four', 5: 'five', 6: 'six', 7: 'seven', 8: 'eight', 9: 'nine', 10: 'ten', 11: 'eleven', 12: 'twelve', 13: 'thirteen', 14: 'fourteen', 15: 'fifteen', 16: 'sixteen', 17: 'seventeen', 18: 'eighteen', 19: 'nineteen', 20: 'twenty', 30: 'thirty', 40: 'forty', 50: 'fifty' };

const ALIAS = { dr: 'doctor', mr: 'mister', mrs: 'missus', vs: 'versus', gonna: 'going', wanna: 'want', ok: 'okay', em: 'them', cause: 'because', cuz: 'because' };
const CONTRACTION = { "it's": 'it is', "that's": 'that is', "what's": 'what is', "there's": 'there is', "here's": 'here is', "he's": 'he is', "she's": 'she is', "let's": 'let us', "who's": 'who is', "can't": 'can not', cannot: 'can not', "won't": 'will not', "ain't": 'is not' };
const expand = (w) => CONTRACTION[w] || w.replace(/^(\w+)n't$/, '$1 not').replace(/^(\w+)'re$/, '$1 are').replace(/^(\w+)'ve$/, '$1 have').replace(/^(\w+)'ll$/, '$1 will').replace(/^(\w+)'m$/, '$1 am').replace(/^(\w+)'d$/, '$1 would');
export function speechWords(s) {
  return String(s || '').toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/\[[^\]]*\]|\([^)]*\)/g, ' ')
    .replace(/\d+/g, (d) => NUM_WORD[+d] || d)
    .replace(/[^\p{L}\p{N}'\s]/gu, ' ')
    .split(/\s+/).map((w) => w.replace(/^'+|'+$/g, '')).filter(Boolean)
    .flatMap((w) => expand(w).split(' '))
    .map((w) => ALIAS[w] || w)
    .slice(0, 600);
}
