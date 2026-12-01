
/**
 * A creator's display name is not a brand name. Platforms return strings like "Jane, MS, RD (@janebakes)" — handle,
 * emoji and all. Cleaned at draft time: a trailing "(@handle)" / "| @handle" goes, decorative symbols and emoji go,
 * and a comma tail is kept only when it is a SHORT credential ("MS, RD", "PhD") rather than a tagline ("Jane,
 * plant-based recipes for busy people"). Falls back to the handle itself when nothing legible is left.
 */
export function cleanCreatorName(display, handle) {
  const h = String(handle || '').replace(/^@/, '').trim();
  let n = String(display || '').replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}\u{200D}]/gu, ' ');
  n = n.replace(/\s*[(\[{]\s*@?[A-Za-z0-9._]+\s*[)\]}]\s*$/g, '');            
  n = n.replace(/\s*[|·•–—-]\s*@[A-Za-z0-9._]+\s*$/g, '');                     
  n = n.replace(/\s*@[A-Za-z0-9._]+\s*$/g, '');                                
  n = n.replace(/\s+/g, ' ').replace(/^[\s|·•–—,-]+|[\s|·•–—,-]+$/g, '').trim();
  const parts = n.split(/\s*,\s*/).filter(Boolean);
  if (parts.length > 1) {
    const tail = parts.slice(1).join(', ');
    const credential = tail.length <= 12 && parts.slice(1).every(t => /^[A-Za-z.]{1,6}$/.test(t) && (/[A-Z]/.test(t.slice(1)) || /\./.test(t) || t.length <= 3));
    n = credential ? `${parts[0]}, ${tail}` : parts[0];
  }
  if (h && n.toLowerCase() === h.toLowerCase()) return n;
  if (n.length < 2 || !/[A-Za-z0-9]/.test(n)) return h || n;
  return n.slice(0, 60);
}

/**
 * A model asked to name a brand from text that names none answers with a placeholder ("Untitled Brand", "Your
 * Brand", "Sem nome definido", "未命名"). A bracketed qualifier is read off and the rest judged on its own, accents are
 * folded, and a name in a non-Latin script is a real name unless it holds no letter. A real name that merely opens on
 * the word ("Untitled Owl Coffee") stays.
 */
export function brandNameIsPlaceholder(name) {
  const raw = String(name || '').trim();
  const head = raw.replace(/\s*[([{（【][^)\]}）】]*[)\]}）】]\s*/gu, ' ').replace(/\s+/g, ' ').trim();
  if (head && head !== raw && brandNameIsPlaceholder(head)) return true;
  if (/^(без\s*(назв|имен)|безымянн|未命名|无名|無題|名称未設定|名前なし|بدون\s*(نام|اسم)|بلا\s*اسم)/u.test(raw.toLowerCase())) return true;
  const n = raw.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z ]/g, ' ').replace(/\s+/g, ' ').trim();
  if (!n) return !/[\p{L}\p{N}]/u.test(raw);
  if (/^(untitled|unnamed|unbenannt\w*|naamloos|naamloze|bez nazwy|isimsiz)\b.*\b(brand|business|company|creator|profile|name|maker|manufacturer|producer|seller|marke|firma|unternehmen|hersteller|merk|bedrijf|marka)$/.test(n)
    || /^(unbenannt\w*|naamloos|naamloze)( (marke|firma|unternehmen|geschaft|betrieb|merk|bedrijf))?$/.test(n)
    || /^marka bez nazwy$/.test(n)) return true;
  return /^(untitled|unnamed)\b.*\b(brand|business|company|creator|profile|name)$/.test(n) || /^(untitled|unnamed|unknown|no name|tbd|n a|your|my|new|the|sample|placeholder)( brand| business| company| creator| profile| name)?$/.test(n) || /^(brand|business|company|creator)( name)?$/.test(n)
    || /^((sem|sin|sans|senza|ohne) (nome|nombre|nom|name|namen|titulo|titre|titolo)( (definido|definida|definito|defini|definie|indicado))?|unbenannt|(sua|tua|minha|nossa|seu|teu|meu|nosso|tu|su|mi|nuestra|nuestro|votre|ta|ma|mon|ton|notre|deine|meine|ihre|unsere|il tuo|la tua|il mio|la mia|uw|mijn) (marca|marque|marke|marchio|empresa|negocio|entreprise|firma|azienda|merk|bedrijf|nome|nombre|nom)|(marca|marque|marke|marchio|empresa|negocio) (sem nome|sin nombre|sans nom|ohne namen|senza nome)|(nome|nombre|nom) (da|de la|de|del|de la) (marca|marque|marchio|empresa)|markenname)$/.test(n);
}

/** The name we may print: a placeholder is never printed ('' instead). */
export function printableBrandName(name) {
  const s = String(name || '').trim();
  return s && !brandNameIsPlaceholder(s) ? s : '';
}
