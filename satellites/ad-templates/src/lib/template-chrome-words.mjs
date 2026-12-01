
export const TEMPLATE_CHROME_EN = Object.freeze({
  delivered: 'Delivered', timestamp: 'Today 9:41 AM', now: 'now', decline: 'Decline', accept: 'Accept',
  share: '{name} would like to share {n} photos', of: '{i} of {n}', askAnything: 'Ask anything', done: 'Done',
  shopNow: 'Shop now', learnMore: 'Learn more', space: 'space', return: 'return', suggestions: Object.freeze(['I', 'The', 'I’m']),
});

const row = (delivered, today, now, decline, accept, share, of, askAnything, done, shopNow, learnMore, space, ret, suggestions) =>
  Object.freeze({ delivered, timestamp: `${today} 9:41`, now, decline, accept, share, of, askAnything, done, shopNow, learnMore, space, return: ret, suggestions: Object.freeze(suggestions) });

export const TEMPLATE_CHROME = Object.freeze({
  English: TEMPLATE_CHROME_EN,
  Portuguese: row('Entregue', 'Hoje', 'agora', 'Recusar', 'Aceitar', '{name} quer compartilhar {n} fotos', '{i} de {n}', 'Pergunte alguma coisa', 'Pronto', 'Compre agora', 'Saiba mais', 'espaço', 'retorno', ['Eu', 'O', 'É']),
  Spanish: row('Entregado', 'Hoy', 'ahora', 'Rechazar', 'Aceptar', '{name} quiere compartir {n} fotos', '{i} de {n}', 'Pregunta lo que quieras', 'Listo', 'Compra ahora', 'Más información', 'espacio', 'intro', ['Yo', 'El', 'Es']),
  French: row('Distribué', 'Aujourd’hui', 'maintenant', 'Refuser', 'Accepter', '{name} souhaite partager {n} photos', '{i} sur {n}', 'Poser une question', 'Terminé', 'Acheter', 'En savoir plus', 'espace', 'retour', ['Je', 'Le', 'C’est']),
  German: row('Zugestellt', 'Heute', 'jetzt', 'Ablehnen', 'Annehmen', '{name} möchte {n} Fotos teilen', '{i} von {n}', 'Frag mich etwas', 'Fertig', 'Jetzt kaufen', 'Mehr erfahren', 'Leerzeichen', 'Return', ['Ich', 'Die', 'Das']),
  Italian: row('Consegnato', 'Oggi', 'ora', 'Rifiuta', 'Accetta', '{name} vorrebbe condividere {n} foto', '{i} di {n}', 'Chiedi qualsiasi cosa', 'Fatto', 'Acquista ora', 'Scopri di più', 'spazio', 'invio', ['Io', 'Il', 'È']),
  Dutch: row('Afgeleverd', 'Vandaag', 'nu', 'Weiger', 'Accepteer', '{name} wil {n} foto’s delen', '{i} van {n}', 'Vraag maar raak', 'Klaar', 'Shop nu', 'Meer informatie', 'spatie', 'return', ['Ik', 'De', 'Het']),
  Polish: row('Dostarczono', 'Dzisiaj', 'teraz', 'Odrzuć', 'Akceptuj', '{name} chce udostępnić zdjęcia ({n})', '{i} z {n}', 'Zapytaj o cokolwiek', 'Gotowe', 'Kup teraz', 'Dowiedz się więcej', 'spacja', 'return', ['Nie', 'To', 'Jak']),
  Romanian: row('Livrat', 'Astăzi', 'acum', 'Refuză', 'Acceptă', '{name} vrea să partajeze fotografii ({n})', '{i} din {n}', 'Întreabă orice', 'Gata', 'Cumpără acum', 'Află mai multe', 'spațiu', 'retur', ['Eu', 'Și', 'Este']),
  Czech: row('Doručeno', 'Dnes', 'nyní', 'Odmítnout', 'Přijmout', '{name} chce sdílet fotky ({n})', '{i} z {n}', 'Zeptejte se na cokoli', 'Hotovo', 'Koupit nyní', 'Zjistit více', 'mezera', 'return', ['Já', 'To', 'Je']),
  Hungarian: row('Kézbesítve', 'Ma', 'most', 'Elutasítás', 'Elfogadás', '{name} {n} fotót szeretne megosztani', '{i}/{n}', 'Kérdezz bármit', 'Kész', 'Vásárolj most', 'További információ', 'szóköz', 'return', ['Én', 'A', 'Az']),
  Danish: row('Leveret', 'I dag', 'nu', 'Afvis', 'Accepter', '{name} vil gerne dele {n} fotos', '{i} af {n}', 'Spørg om hvad som helst', 'Færdig', 'Køb nu', 'Læs mere', 'mellemrum', 'retur', ['Jeg', 'Det', 'Er']),
  Swedish: row('Levererat', 'I dag', 'nu', 'Avböj', 'Godkänn', '{name} vill dela {n} bilder', '{i} av {n}', 'Fråga vad som helst', 'Klart', 'Handla nu', 'Läs mer', 'blanksteg', 'retur', ['Jag', 'Det', 'Är']),
  Norwegian: row('Levert', 'I dag', 'nå', 'Avslå', 'Godta', '{name} vil dele {n} bilder', '{i} av {n}', 'Spør om hva som helst', 'Ferdig', 'Kjøp nå', 'Les mer', 'mellomrom', 'retur', ['Jeg', 'Det', 'Er']),
  Finnish: row('Toimitettu', 'Tänään', 'nyt', 'Hylkää', 'Hyväksy', '{name} haluaa jakaa kuvia ({n})', '{i}/{n}', 'Kysy mitä tahansa', 'Valmis', 'Osta nyt', 'Lue lisää', 'välilyönti', 'rivinvaihto', ['Minä', 'Se', 'On']),
  Greek: row('Παραδόθηκε', 'Σήμερα', 'τώρα', 'Απόρριψη', 'Αποδοχή', '{name} θέλει να μοιραστεί {n} φωτογραφίες', '{i} από {n}', 'Ρωτήστε οτιδήποτε', 'Τέλος', 'Αγόρασε τώρα', 'Μάθετε περισσότερα', 'διάστημα', 'αλλαγή', ['Εγώ', 'Το', 'Είναι']),
  Turkish: row('Teslim Edildi', 'Bugün', 'şimdi', 'Reddet', 'Kabul Et', '{name} {n} fotoğraf paylaşmak istiyor', '{i}/{n}', 'İstediğini sor', 'Bitti', 'Hemen al', 'Daha fazla bilgi', 'boşluk', 'return', ['Ben', 'Bu', 'Bir']),
  Russian: row('Доставлено', 'Сегодня', 'сейчас', 'Отклонить', 'Принять', '{name} хочет поделиться фото ({n})', '{i} из {n}', 'Спросите что-нибудь', 'Готово', 'Купить сейчас', 'Подробнее', 'пробел', 'ввод', ['Я', 'И', 'Это']),
  Ukrainian: row('Доставлено', 'Сьогодні', 'зараз', 'Відхилити', 'Прийняти', '{name} хоче поділитися фото ({n})', '{i} з {n}', 'Запитайте будь-що', 'Готово', 'Купити зараз', 'Докладніше', 'пробіл', 'ввід', ['Я', 'І', 'Це']),
  Arabic: row('تم التسليم', 'اليوم', 'الآن', 'رفض', 'قبول', '{name} يريد مشاركة {n} صور', '{i} من {n}', 'اسأل عن أي شيء', 'تم', 'تسوّق الآن', 'اعرف المزيد', 'مسافة', 'رجوع', ['أنا', 'في', 'هذا']),
  Persian: row('تحویل داده شد', 'امروز', 'اکنون', 'رد کردن', 'پذیرفتن', '{name} می‌خواهد {n} عکس را به اشتراک بگذارد', '{i} از {n}', 'هر چیزی بپرسید', 'انجام شد', 'همین حالا بخرید', 'بیشتر بدانید', 'فاصله', 'بازگشت', ['من', 'این', 'است']),
  Urdu: row('ڈیلیور ہو گیا', 'آج', 'ابھی', 'مسترد کریں', 'قبول کریں', '{name} {n} تصاویر شیئر کرنا چاہتا ہے', '{n} میں سے {i}', 'کچھ بھی پوچھیں', 'ہو گیا', 'ابھی خریدیں', 'مزید جانیں', 'اسپیس', 'واپس', ['میں', 'یہ', 'ہے']),
  Hebrew: row('נמסר', 'היום', 'עכשיו', 'דחה', 'קבל', '{name} רוצה לשתף {n} תמונות', '{i} מתוך {n}', 'שאל כל דבר', 'בוצע', 'לקנייה', 'למידע נוסף', 'רווח', 'חזרה', ['אני', 'זה', 'את']),
  Hindi: row('डिलीवर हुआ', 'आज', 'अभी', 'अस्वीकार करें', 'स्वीकार करें', '{name} {n} फ़ोटो शेयर करना चाहता है', '{n} में से {i}', 'कुछ भी पूछें', 'हो गया', 'अभी खरीदें', 'और जानें', 'स्पेस', 'रिटर्न', ['मैं', 'यह', 'है']),
  Bengali: row('ডেলিভার হয়েছে', 'আজ', 'এখন', 'প্রত্যাখ্যান', 'গ্রহণ', '{name} {n}টি ছবি শেয়ার করতে চায়', '{n}-এর মধ্যে {i}', 'যেকোনো কিছু জিজ্ঞাসা করুন', 'সম্পন্ন', 'এখনই কিনুন', 'আরও জানুন', 'স্পেস', 'রিটার্ন', ['আমি', 'এটা', 'হয়']),
  Indonesian: row('Terkirim', 'Hari ini', 'sekarang', 'Tolak', 'Terima', '{name} ingin berbagi {n} foto', '{i} dari {n}', 'Tanyakan apa saja', 'Selesai', 'Beli sekarang', 'Pelajari lebih lanjut', 'spasi', 'return', ['Saya', 'Ini', 'Dan']),
  Malay: row('Dihantar', 'Hari ini', 'sekarang', 'Tolak', 'Terima', '{name} ingin berkongsi {n} foto', '{i} daripada {n}', 'Tanya apa sahaja', 'Selesai', 'Beli sekarang', 'Ketahui lebih lanjut', 'ruang', 'return', ['Saya', 'Ini', 'Dan']),
  Filipino: row('Naihatid', 'Ngayon', 'ngayon', 'Tanggihan', 'Tanggapin', 'Gustong magbahagi ni {name} ng {n} larawan', '{i} sa {n}', 'Magtanong ng kahit ano', 'Tapos na', 'Bumili na', 'Matuto pa', 'space', 'return', ['Ako', 'Ang', 'Sa']),
  Vietnamese: row('Đã gửi', 'Hôm nay', 'bây giờ', 'Từ chối', 'Chấp nhận', '{name} muốn chia sẻ {n} ảnh', '{i}/{n}', 'Hỏi bất kỳ điều gì', 'Xong', 'Mua ngay', 'Tìm hiểu thêm', 'dấu cách', 'xuống dòng', ['Tôi', 'Là', 'Có']),
  Thai: row('ส่งถึงแล้ว', 'วันนี้', 'ตอนนี้', 'ปฏิเสธ', 'ยอมรับ', '{name} ต้องการแชร์รูปภาพ {n} รูป', '{i} จาก {n}', 'ถามอะไรก็ได้', 'เสร็จสิ้น', 'ซื้อเลย', 'ดูเพิ่มเติม', 'เว้นวรรค', 'ป้อนกลับ', ['ฉัน', 'ที่', 'เป็น']),
  Japanese: row('配信済み', '今日', '今', '辞退', '受け入れる', '{name}が写真{n}枚を共有しようとしています', '{i}/{n}', '何でも質問してください', '完了', '今すぐ購入', '詳しく見る', '空白', '改行', ['私', 'は', 'です']),
  Korean: row('전송됨', '오늘', '지금', '거절', '수락', '{name}님이 사진 {n}장을 공유하려고 합니다', '{i}/{n}', '무엇이든 물어보세요', '완료', '지금 구매', '자세히 알아보기', '스페이스', '리턴', ['나는', '이', '그']),
  'Chinese (Simplified)': row('已送达', '今天', '现在', '拒绝', '接受', '{name}想共享 {n} 张照片', '{i}/{n}', '有问题，尽管问', '完成', '立即购买', '了解更多', '空格', '换行', ['我', '的', '是']),
  'Chinese (Traditional)': row('已送達', '今天', '現在', '拒絕', '接受', '{name}想分享 {n} 張照片', '{i}/{n}', '有問題，儘管問', '完成', '立即購買', '了解更多', '空格', '換行', ['我', '的', '是']),
});

/** The chrome words for a canonical language name, every field filled (English for an unknown language or a missing field). */
export function templateChrome(language) {
  const r = TEMPLATE_CHROME[String(language || '')];
  if (!r || r === TEMPLATE_CHROME_EN) return { ...TEMPLATE_CHROME_EN, suggestions: [...TEMPLATE_CHROME_EN.suggestions], language: 'English' };
  const out = { language: String(language) };
  for (const k of Object.keys(TEMPLATE_CHROME_EN)) out[k] = r[k] != null && (Array.isArray(r[k]) ? r[k].length : String(r[k]).trim()) ? (Array.isArray(r[k]) ? [...r[k]] : r[k]) : (Array.isArray(TEMPLATE_CHROME_EN[k]) ? [...TEMPLATE_CHROME_EN[k]] : TEMPLATE_CHROME_EN[k]);
  return out;
}

/**
 * The words a template draws, read off `config.chrome` (set by the server for a non-English ad). Each field is plain text of
 * at most 60 characters; anything missing or empty is the English word, so a template rendered with no chrome is byte-for-byte
 * the English ad it always was.
 */
export function chromeWords(chrome) {
  const c = chrome && typeof chrome === 'object' ? chrome : {};
  const clean = (v, d) => { const t = String(v ?? '').replace(/[<>]/g, '').replace(/\s+/g, ' ').trim().slice(0, 60); return t || d; };
  const out = {};
  for (const [k, d] of Object.entries(TEMPLATE_CHROME_EN)) {
    if (Array.isArray(d)) { const a = Array.isArray(c[k]) ? c[k].slice(0, 3).map((x, i) => clean(x, d[i])) : []; out[k] = a.length === 3 ? a : [...d]; }
    else out[k] = clean(c[k], d);
  }
  return out;
}

/** Fill {slot}s in a chrome line. Values are inserted as given (the caller escapes for HTML). */
export function fillChrome(line, vars = {}) {
  return String(line).replace(/\{(\w+)\}/g, (m, k) => (k in vars ? String(vars[k]) : m));
}

/**
 * One step inside renderTemplate(): a non-English ad's config carries `chrome` (the words above, for the template to
 * draw) and any button label the caller left empty is the language's own ("Shop now" / "Learn more" were the English
 * fallbacks inside the templates). A caller's own words are never replaced. English changes nothing. Mutates and returns config.
 */
export function applyTemplateChrome(templateId, config, language) {
  if (!config || typeof config !== 'object') return config;
  const cw = templateChrome(language);
  if (cw.language === 'English') return config;
  if (!config.chrome || typeof config.chrome !== 'object') { const { language: _l, ...words } = cw; config.chrome = words; }
  const empty = (v) => !String(v ?? '').trim();
  const learn = templateId === 'myth-vs-fact' || templateId === 'carousel';
  const ec = config.endCard;
  if (ec && typeof ec === 'object' && !Array.isArray(ec) && empty(ec.cta)) ec.cta = learn ? cw.learnMore : cw.shopNow;
  if (templateId === 'static-mockup' && config.style === 'card' && empty(config.cta)) config.cta = cw.shopNow;
  if (templateId === 'carousel' && config.cta && typeof config.cta === 'object' && empty(config.cta.cta)) config.cta.cta = cw.learnMore;
  return config;
}
