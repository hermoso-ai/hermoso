
export const BOARD_SHAPE = Object.freeze({
  aspectRatio: '21:9',
  ratio: 21 / 9,
  aspectTolerance: 0.12,
  slotAspect: '9:16',
  slotCap: 8,
  slotsByKind: Object.freeze({ review: 6, try_on: 6, product: 4, unboxing: 4, tutorial: 4 }),
  painterWithCreator: true,
  imageSize: '2K',
});

const KIND_BY_RECIPE = Object.freeze({
  ugc_selfie: 'review', product_review: 'review', testimonial_video: 'review',
  ugc_tryon: 'try_on',
  ugc_product: 'product',
  ugc_unboxing: 'unboxing',
  ugc_demo: 'tutorial',
});

export function boardKindFor(recipe) { return KIND_BY_RECIPE[String(recipe || '')] || null; }

export function boardSlotsFor(recipe) {
  const k = boardKindFor(recipe);
  return (k && BOARD_SHAPE.slotsByKind[k]) || BOARD_SHAPE.slotCap;
}

export function boardPainterFor({ userImageModel = '', planBmodel = '', hasCreator = false, catalog = [] } = {}) {
  if (userImageModel) return '';
  if (hasCreator && !BOARD_SHAPE.painterWithCreator) return '';
  const rows = (Array.isArray(catalog) ? catalog : []).filter(Boolean);
  const paintsSheet = (m) => (m.aspects || m.aspectRatios || []).includes(BOARD_SHAPE.aspectRatio);
  const planned = rows.find((m) => m.id === planBmodel);
  if (planned && paintsSheet(planned)) return planned.id;
  return (rows.find(paintsSheet) || {}).id || '';
}

export function boardAspectKept(w, h) {
  const ar = h ? Number(w) / Number(h) : 0;
  return !!ar && Math.abs(ar - BOARD_SHAPE.ratio) / BOARD_SHAPE.ratio <= BOARD_SHAPE.aspectTolerance;
}

export const BOARD_CANVAS = Object.freeze({ width: 2688, height: 1152 });
export function boardPaintCanvas({ row = null, aspectRatio = '', imageSize = null } = {}) {
  return row && row.exactSize === true && aspectRatio === BOARD_SHAPE.aspectRatio && imageSize === BOARD_SHAPE.imageSize
    ? { width: BOARD_CANVAS.width, height: BOARD_CANVAS.height } : null;
}
