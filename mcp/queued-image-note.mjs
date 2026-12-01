const ROUTE_CLAIM = /\s*The brand's real logo file is laid over the finished picture \([^)]*\)\./;
export function joinQueuedImageNote(routeNote, raw) {
  const lo = raw && raw.logoOverlay;
  let route = String(routeNote ?? '');
  if (lo && lo.applied === true && lo.chosen && lo.chosen !== 'asked') route = route.replace(ROUTE_CLAIM, '');
  return [route.trim(), String(raw?.productNote ?? '').trim()].filter(Boolean).join(' ');
}
