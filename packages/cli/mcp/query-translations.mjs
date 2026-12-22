
import QUERY_LEXICON from './query-lexicon.mjs';

export const foldAccents = (s) => String(s || '').normalize('NFD').replace(/[̀-ͯ]/g, '')
  .replace(/ł/g, 'l').replace(/Ł/g, 'L').replace(/ø/g, 'o').replace(/Ø/g, 'O').replace(/ß/g, 'ss').replace(/æ/g, 'ae').replace(/œ/g, 'oe').replace(/đ/g, 'd');

export const queryKey = (s) => foldAccents(String(s || '').toLowerCase()).replace(/[^\p{L}\p{N}]/gu, '');

export const QUERY_TRANSLATION_ROWS = Object.freeze([
  ['game', ['jeu', 'jeux', 'juego', 'juegos', 'jogo', 'jogos', 'spiel', 'spiele', 'gioco', 'giochi', 'gra', 'gry', 'игра', 'игру', 'игры', 'гра', 'لعبة', 'العاب']],
  ['ad', ['publicite', 'publicites', 'pub', 'pubs', 'annonce', 'annonces', 'anuncio', 'anuncios', 'publicidad', 'publicidade', 'werbung', 'anzeige', 'anzeigen', 'annuncio', 'annunci', 'pubblicita', 'reklama', 'reklamy', 'ogłoszenie', 'реклама', 'рекламу', 'рекламы', 'объявление', 'оголошення', 'إعلان', 'اعلان', 'إعلانات', 'اعلانات']],
  ['publish', ['publier', 'publication', 'publicar', 'publicacion', 'publicacao', 'postear', 'postar', 'veroffentlichen', 'posten', 'pubblicare', 'pubblicazione', 'opublikuj', 'opublikować', 'publikacja', 'publikuj', 'опубликовать', 'опубликуй', 'публикация', 'публикацию', 'пост', 'опублікувати', 'публікація', 'نشر', 'انشر', 'منشور']],
  ['schedule', ['programmer', 'planifier', 'planifié', 'programmation', 'planification', 'programar', 'programación', 'agendar', 'agendamento', 'programação', 'planen', 'einplanen', 'terminieren', 'programmare', 'pianificare', 'programmazione', 'calendrier', 'calendario', 'zaplanuj', 'zaplanować', 'harmonogram', 'запланировать', 'запланируй', 'расписание', 'запланувати', 'розклад', 'جدولة', 'جدول']],
  ['competitor', ['concurrent', 'concurrents', 'concurrence', 'competidor', 'competidores', 'competencia', 'concorrente', 'concorrentes', 'concorrência', 'concorrenti', 'konkurrent', 'konkurrenten', 'wettbewerber', 'mitbewerber', 'konkurent', 'konkurenci', 'konkurencja', 'конкурент', 'конкуренты', 'конкурентов', 'конкуренти', 'منافس', 'منافسين', 'منافسون']],
  ['image', ['imagen', 'imagenes', 'imagem', 'imagens', 'bild', 'bilder', 'immagine', 'immagini', 'foto', 'fotos', 'visuel', 'visuels', 'affiche', 'plakat', 'obraz', 'obrazek', 'zdjęcie', 'zdjęcia', 'grafika', 'изображение', 'картинка', 'картинку', 'фото', 'фотография', 'зображення', 'фотографія', 'صورة', 'صور']],
  ['video', ['wideo', 'filmik', 'видео', 'видеоролик', 'ролик', 'відео', 'فيديو']],
  ['voice', ['voix', 'voz', 'stimme', 'voce', 'głos', 'голос', 'صوت']],
  ['voiceover', ['voixoff', 'locución', 'locução', 'озвучка', 'озвучення']],
  ['dub', ['doublage', 'doblaje', 'dublagem', 'doppiaggio', 'дубляж']],
  ['subtitle', ['soustitres', 'soustitre', 'subtitulos', 'subtitulo', 'legenda', 'legendas', 'untertitel', 'sottotitoli', 'sottotitolo', 'napisy', 'субтитры', 'субтитри']],
  ['clip', ['extrait', 'extraits', 'recorte', 'recortes', 'corte', 'cortes', 'fragmento', 'clipe', 'clipes', 'ausschnitt', 'ausschnitte', 'ritaglio', 'spezzone', 'frammento', 'klip', 'klipy', 'клип', 'нарезка', 'фрагмент', 'кліп', 'مقطع']],
  ['campaign', ['campagne', 'campagnes', 'campana', 'campanas', 'campanha', 'campanhas', 'kampagne', 'kampagnen', 'campagna', 'kampania', 'kampanie', 'кампания', 'кампанию', 'кампанія', 'حملة', 'حملات']],
  ['report', ['rapport', 'informe', 'relatorio', 'bericht', 'statistiques', 'estadisticas', 'estatisticas', 'statistiken', 'statistiche', 'raport', 'raporty', 'statystyki', 'отчет', 'звіт', 'статистика']],
  ['analytics', ['analytique', 'analíticas', 'analítica', 'análisis', 'análise', 'analisi', 'analityka', 'аналитика', 'аналітика', 'تحليلات', 'إحصائيات', 'احصائيات']],
  ['performance', ['rendimiento', 'desempenho', 'leistung', 'prestazioni', 'wydajność', 'эффективность', 'أداء']],
  ['result', ['resultats', 'resultados', 'risultati', 'ergebnisse', 'wyniki', 'результаты', 'результати', 'نتائج']],
  ['budget', ['presupuesto', 'orcamento', 'budżet', 'бюджет', 'ميزانية']],
  ['audience', ['publico', 'audiencia', 'zielgruppe', 'pubblico', 'odbiorcy', 'аудитория', 'аудиторія', 'جمهور']],
  ['targeting', ['ciblage', 'cible', 'segmentación', 'segmentação', 'targetowanie', 'таргетинг']],
  ['comment', ['commentaire', 'commentaires', 'comentario', 'comentarios', 'kommentar', 'kommentare', 'commento', 'commenti', 'komentarz', 'komentarze', 'комментарий', 'комментарии', 'коментар', 'коментарі', 'تعليق', 'تعليقات']],
  ['reply', ['répondre', 'réponse', 'responder', 'respuesta', 'resposta', 'antworten', 'antwort', 'rispondere', 'risposta', 'odpowiedz', 'odpowiedź', 'ответить', 'ответ', 'відповісти', 'відповідь', 'رد']],
  ['message', ['mensaje', 'mensajes', 'mensagem', 'mensagens', 'nachricht', 'nachrichten', 'messaggio', 'messaggi', 'wiadomość', 'wiadomości', 'сообщение', 'сообщения', 'повідомлення', 'رسالة', 'رسائل']],
  ['thumbnail', ['miniature', 'miniatura', 'miniaturka', 'vorschaubild', 'vignette', 'превью', 'мініатюра', 'миниатюра', 'مصغرة']],
  ['cover', ['portada', 'capa', 'copertina', 'titelbild', 'okładka', 'обложка', 'обкладинка']],
  ['music', ['musique', 'musica', 'musicas', 'musik', 'muzyka', 'chanson', 'canción', 'canção', 'canzone', 'piosenka', 'музыка', 'музыку', 'музика', 'موسيقى']],
  ['logo', ['logotipo', 'логотип', 'лого', 'شعار']],
  ['product', ['produit', 'produits', 'producto', 'productos', 'produto', 'produtos', 'produkt', 'produkte', 'prodotto', 'prodotti', 'produkty', 'товар', 'товары', 'продукт', 'منتج', 'منتجات']],
  ['translate', ['traduire', 'traduction', 'traducir', 'traducción', 'traduzir', 'tradução', 'ubersetzen', 'übersetzung', 'tradurre', 'traduzione', 'przetłumacz', 'tłumaczenie', 'перевести', 'перевод', 'перекласти', 'переклад', 'ترجمة', 'ترجم']],
  ['create', ['creer', 'crear', 'criar', 'erstellen', 'creare', 'stwórz', 'utwórz', 'создать', 'создай', 'створити', 'створи', 'إنشاء', 'انشاء']],
  ['generate', ['générer', 'generar', 'gerar', 'generieren', 'generare', 'wygeneruj', 'сгенерировать', 'сгенерируй', 'згенерувати', 'توليد']],
  ['edit', ['editar', 'bearbeiten', 'modificare', 'edytuj', 'редактировать', 'изменить', 'редагувати', 'تعديل']],
  ['delete', ['supprimer', 'eliminar', 'borrar', 'excluir', 'löschen', 'eliminare', 'cancellare', 'usuń', 'удалить', 'видалити', 'حذف']],
  ['brand', ['marque', 'marca', 'marke', 'marchio', 'бренд', 'علامة']],
  ['store', ['tienda', 'loja', 'negozio', 'sklep', 'магазин', 'متجر']],
  ['email', ['courriel', 'correo', 'письмо', 'почта', 'بريد']],
  ['carousel', ['carrousel', 'carrusel', 'carrossel', 'karussell', 'carosello', 'karuzela', 'карусель']],
  ['influencer', ['influenceur', 'influenceurs', 'influenceuse', 'influenciador', 'influenciadores', 'influencerin', 'блогер', 'блогеры', 'інфлюенсер', 'مؤثر']],
  ['text', ['texte', 'texto', 'testo', 'tekst', 'текст', 'نص']],
  ['resize', ['redimensionner', 'redimensionar', 'ridimensionare', 'размер', 'розмір']],
  ['background', ['arrièreplan', 'fondo', 'hintergrund', 'sfondo', 'tło', 'фон', 'خلفية']],
  ['story', ['histoire', 'historia', 'историю', 'история', 'історія', 'قصة']],
]);

const _conflicts = [];
const _map = {};
for (const [en, words] of QUERY_TRANSLATION_ROWS) {
  for (const w of words) {
    const k = queryKey(w);
    if (!k) continue;
    if (_map[k] && _map[k] !== en) { _conflicts.push(`${w} → ${_map[k]} and ${en}`); continue; }
    _map[k] = en;
  }
}
export const QUERY_TRANSLATION_CONFLICTS = Object.freeze(_conflicts);
export const QUERY_TRANSLATIONS = Object.freeze(_map);

export const translateQueryWord = (raw) => {
  const k = queryKey(raw);
  if (!k) return null;
  if (QUERY_TRANSLATIONS[k]) return QUERY_TRANSLATIONS[k];
  if (k.startsWith('ال') && k.length > 3 && QUERY_TRANSLATIONS[k.slice(2)]) return QUERY_TRANSLATIONS[k.slice(2)];
  return null;
};
export const isNonLatinWord = (raw) => /[^\x00-\x7f]/.test(foldAccents(String(raw || '')));

export const UNSPACED = /[\u3040-\u30ff\u3400-\u9fff\u0e00-\u0e7f]/;
export const foldQuery = (s) => foldAccents(String(s || '').toLowerCase()).replace(/ı/g, 'i').normalize('NFC');
let _pieces = null;
const pieces = () => { if (!_pieces) { _pieces = new Map(); for (const [en, list] of Object.entries(QUERY_LEXICON)) for (const p of list.split('|')) _pieces.set(p, en); } return _pieces; };
export function englishQuery(raw, known = () => false, glued = () => false) {
  const q = String(raw || ''), P = pieces(), out = [];
  const toks = q.trim().split(/[\s,]+/).filter(Boolean).flatMap((t) => (/[\p{L}\p{M}][-‐‑–'’.][\p{L}]/u.test(t) && !t.includes('_') && !translateQueryWord(t) && !known(foldQuery(t).replace(/[^a-z0-9]/g, '')) ? t.split(/[-‐‑–'’.]+/).filter(Boolean) : [t]));
  for (let i = 0; i < toks.length; i++) {
    const t = toks[i], w = foldQuery(t).replace(/[^\p{L}\p{M}\p{N}]/gu, ''), plain = /^[a-z0-9_]*$/.test(w);
    if (!w || t.includes('_') ) { out.push(t); continue; }
    if (translateQueryWord(t)) { out.push(translateQueryWord(t)); continue; }
    if (UNSPACED.test(w)) {
      const found = []; for (let k = 0; k < w.length;) { let L = Math.min(10, w.length - k); while (L >= 2 && !P.has(w.slice(k, k + L))) L--; if (L >= 2) { found.push(P.get(w.slice(k, k + L))); k += L; } else k++; }
      out.push(...(found.length ? found : [t])); continue;
    }
    const bare = (x) => (x ? foldQuery(x).replace(/[^\p{L}\p{M}\p{N}]/gu, '') : ''), next = bare(toks[i + 1]), after = bare(toks[i + 2]);
    const pairNext = after && P.has(`${next} ${after}`) && P.has(w);
    if (next && !pairNext && !(plain && known(w) && known(next)) && P.has(`${w} ${next}`)) { out.push(P.get(`${w} ${next}`)); i++; continue; }
    if (plain && (w.length < 3 || known(w))) { out.push(t); continue; }
    let en = P.get(w); if (!en && plain && glued(w)) { out.push(t); continue; }
    for (let L = Math.min(7, w.length); !en && L >= 4; L--) en = P.get(w.slice(0, L) + '*');
    out.push(en || t);
  }
  return out.join(' ') === toks.join(' ') ? q : out.join(' ');
}
