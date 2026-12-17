
export const brandNameKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '');
export const sameBrandName = (a, b) => { const k = brandNameKey(a); return !!k && k === brandNameKey(b); };

export const NO_PRODUCT_WORDS = Object.freeze([
  'none', 'no', 'no product', 'no products', 'null', 'n/a', 'nothing', 'without product', 'no specific product',
  'ninguno', 'ninguna', 'nada', 'sin producto', 'ningún producto', 'ningun producto', 'nenhum', 'nenhuma', 'sem produto', 'nenhum produto', 'não', 'nao',
  'aucun', 'aucune', 'rien', 'sans produit', 'aucun produit', 'non',
  'kein', 'keine', 'keins', 'keines', 'nichts', 'ohne produkt', 'kein produkt', 'nein',
  'nessuno', 'nessuna', 'niente', 'senza prodotto', 'nessun prodotto',
  'geen', 'geen product', 'niets', 'zonder product', 'nee',
  'brak', 'żaden', 'żadna', 'żadne', 'bez produktu', 'nic', 'nie',
  'yok', 'hiçbiri', 'ürün yok', 'ürünsüz', 'hayır',
  'tidak ada', 'tanpa produk', 'tidak', 'tiada',
  'нет', 'ничего', 'никакой', 'без продукта', 'без товара', 'немає', 'ніякий',
  'لا يوجد', 'لا شيء', 'بدون منتج', 'لا', 'لايوجد',
  '无', '無', '没有', '沒有', '无产品', '無產品', '不需要', '不用',
  'なし', '無し', 'ありません', '商品なし', 'いいえ',
  '없음', '없다', 'कोई नहीं', 'कुछ नहीं', 'không', 'không có', 'ไม่มี',
]);
const noneKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[\s　.,;:!?¡¿。、，！？"'`«»“”‘’()[\]{}\-–—_]+/gu, ' ').trim();
const NONE_KEYS = new Set(NO_PRODUCT_WORDS.map(noneKey));
export const isNoProduct = (p) => p === null || (typeof p === 'string' && NONE_KEYS.has(noneKey(p)));

const REFERENCE_HOST_RE = /(?:^|\.)(?:tiktok\.com|tiktokv\.com|youtube\.com|youtu\.be|instagram\.com|instagr\.am|facebook\.com|fb\.com|fb\.watch|fb\.me|messenger\.com|x\.com|twitter\.com|t\.co|threads\.net|threads\.com|vimeo\.com|snapchat\.com|reddit\.com|redd\.it|linkedin\.com|lnkd\.in|bsky\.app|twitch\.tv|kwai\.com|adstransparency\.google\.com)$/i;
export function isReferenceLink(u) {
  const s = String(u || '').trim();
  if (!/^https?:\/\//i.test(s)) return false;
  let host = ''; try { host = new URL(s).hostname; } catch { return false; }
  return REFERENCE_HOST_RE.test(host.replace(/\.$/, ''));
}
export const linksIn = (text) => (String(text || '').match(/https?:\/\/[^\s"'<>]+/gi) || []).map((u) => u.replace(/[).,;:!?\]}'"»”’]+$/u, ''));
export const productLinkIn = (text) => linksIn(text).find((u) => !isReferenceLink(u)) || '';

export const productCheckFlagged = (raw) => { const r = raw && typeof raw === 'object' ? raw : {}; const v = r.productCheck && r.productCheck.verdict; return v === 'mismatch' || v === 'absent' || !!(r.labelPass && typeof r.labelPass.note === 'string' && r.labelPass.note.trim()); };
export function flaggedPhotoNotes(results) {
  const out = [];
  (Array.isArray(results) ? results : []).forEach((r, i) => { const raw = r && r.raw; if (!productCheckFlagged(raw)) return; const n = String(raw.productNote || '').trim() || (raw.productCheck && raw.productCheck.verdict === 'absent' ? 'Your product is missing from this image.' : 'The product in this image does not match your product photo.'); out.push(`Photo ${i + 1}: ${n}`); });
  return out;
}

const NO_TEXT_PHRASES = [
  'no text', 'no texts', 'no words', 'no wording', 'no copy', 'no lettering', 'no letters', 'no typography', 'no headline', 'no headlines', 'no captions', 'no caption', 'no writing', 'no on-image text', 'no text overlay', 'no text overlays', 'without text', 'without any text', 'without words', 'without any words', 'without lettering', 'text-free', 'text free', 'textless', 'free of text', 'zero text', "don't add text", "don't add any text", 'do not add text', 'do not add any text', "don't include text", "don't include any text", 'do not include text', 'do not include any text', "don't put text", 'do not put text', "don't write", 'do not write', 'no text on it', 'no text on the image',
  'sin texto', 'sin textos', 'sin letras', 'sin palabras', 'sin titular', 'sin titulares', 'sin escritura', 'sin copy', 'no pongas texto', 'no pongas textos', 'no agregues texto', 'no añadas texto', 'no incluyas texto', 'ningún texto', 'ningun texto', 'nada de texto',
  'sem texto', 'sem textos', 'sem letras', 'sem palavras', 'sem escrita', 'não coloque texto', 'nao coloque texto', 'nenhum texto',
  'sans texte', 'sans textes', 'sans mots', 'sans écriture', 'sans ecriture', 'sans lettrage', 'pas de texte', 'aucun texte',
  'ohne text', 'ohne texte', 'ohne schrift', 'ohne wörter', 'ohne worte', 'kein text', 'keine texte', 'keine schrift', 'keine wörter', 'textfrei',
  'senza testo', 'senza testi', 'senza scritte', 'senza parole', 'nessun testo', 'niente testo',
  'zonder tekst', 'geen tekst', 'utan text', 'ingen text', 'uden tekst', 'ingen tekst', 'uten tekst', 'ilman tekstiä', 'ilman tekstia',
  'bez tekstu', 'bez napisów', 'bez napisow', 'bez textu', 'bez nápisů', 'fără text', 'fara text', 'szöveg nélkül', 'χωρίς κείμενο',
  'yazısız', 'metinsiz', 'yazı olmadan', 'metin olmadan', 'tanpa teks', 'tanpa tulisan', 'không có chữ', 'không chữ', 'không văn bản', 'walang text', 'walang teksto',
  'без текста', 'без надписей', 'без надписи', 'без слов', 'без тексту', 'без написів', 'без текст', 'без надписа',
  'بدون نص', 'بدون نصوص', 'بدون كتابة', 'بدون كلمات', 'بلا نص', 'بلا كتابة', 'دون نص', 'بدون متن', 'بدون نوشته', 'بغیر متن', 'بغیر ٹیکسٹ', 'בלי טקסט', 'ללא טקסט', 'בלי כיתוב', 'ללא כיתוב',
  'बिना टेक्स्ट', 'बिना शब्द', 'बिना लिखावट', 'टेक्स्ट नहीं', 'টেক্সট ছাড়া', 'ไม่มีข้อความ', 'ไม่มีตัวหนังสือ',
  'テキストなし', 'テキスト無し', '文字なし', '文字無し', '文字を入れない', 'テキストを入れない', '无文字', '無文字', '不要文字', '没有文字', '沒有文字', '不含文字', '无字', '不加文字', '텍스트 없이', '텍스트 없는', '글자 없이', '글자 없는', '문구 없이',
];
const NO_TEXT_EXCEPT = /^[\s,:;(—–-]*(?:(?:additional|extra|further|else|adicional|adicionales|extra|más|mais|adicional|supplémentaire|supplementaire|weiteren|weitere|aggiuntivo|aggiuntivi|дополнительного|إضافي)\b|except|other than|besides|apart from|aside from|beyond|but|excepto|salvo|menos|aparte de|além de|exceto|sauf|à part|hormis|außer|bis auf|tranne|eccetto|behalve|oprócz|poza|кроме|крім|ماعدا|باستثناء|除了|以外|외에)\b/iu;
const ntKey = (s) => String(s ?? '').normalize('NFKC').toLowerCase().replace(/[’`]/g, "'").replace(/\s+/g, ' ');
const NO_TEXT_KEYS = [...new Set(NO_TEXT_PHRASES.map(ntKey))];
const isWordChar = (c) => !!c && /[\p{L}\p{N}]/u.test(c);
export function asksNoText(prompt) {
  const s = ntKey(prompt);
  if (!s.trim()) return false;
  for (const k of NO_TEXT_KEYS) {
    for (let i = s.indexOf(k); i >= 0; i = s.indexOf(k, i + 1)) {
      const before = s[i - 1], after = s[i + k.length];
      const latin = /^[a-zà-ÿ]/i.test(k);
      if (latin && (isWordChar(before) || isWordChar(after))) continue;
      if (NO_TEXT_EXCEPT.test(s.slice(i + k.length, i + k.length + 24))) continue;
      return true;
    }
  }
  return false;
}
