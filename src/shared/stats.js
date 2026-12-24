/** Nearest-rank percentile of an unsorted list. */
export function percentile(values, q) {
  const sorted = Float64Array.from(values).sort();
  return sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(q * sorted.length) - 1))];
}
export const median = (values) => percentile(values, 0.5);

export function summarize(values) {
  return { median: percentile(values, 0.5), p95: percentile(values, 0.95), p99: percentile(values, 0.99) };
}

export function shuffle(list, random) {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** FNV-1a over the raw bits, so two runs can be compared without keeping them. */
export function hashBits(floats) {
  const words = new Uint32Array(floats.buffer, floats.byteOffset, floats.length);
  let h = 0x811c9dc5;
  for (const w of words) h = Math.imul(h ^ w, 0x01000193) ^ (w >>> 15);
  return (h >>> 0).toString(16).padStart(8, '0');
}

/**
 * Compare two sets of per-repeat medians. It is only a win when every repeat of one
 * beats every repeat of the other and the middle values differ by at least 3%.
 */
export function verdict(a, b) {
  const ratio = median(a) / median(b);
  const apart = Math.max(...a) < Math.min(...b) || Math.max(...b) < Math.min(...a);
  if (!apart || Math.abs(ratio - 1) < 0.03) return { ratio, result: 'tie' };
  return { ratio, result: ratio < 1 ? 'first' : 'second' };
}
