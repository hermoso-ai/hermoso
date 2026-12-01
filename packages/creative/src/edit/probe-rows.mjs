export function parseProbeRows(stdout) {
  const rows = String(stdout || '').split('\n').map((x) => x.trim()).filter(Boolean).map((x) => x.split(','));
  const stream = rows.find((r) => r.length > 1) || [];
  const single = rows.filter((r) => r.length === 1);
  const durRaw = single.length ? single[single.length - 1][0] : '';
  const dur = parseFloat(durRaw) || 0;
  return { stream, dur };
}
