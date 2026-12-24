// The headline as geometry, not as a font: thick strokes measured with plain
// arithmetic. Every browser and Node get exactly the same letters and particles.

export const ASPECT = 2.1;      // stage width / height
const HALF = 0.052;             // half stroke width, in stage heights

const seg = (x0, y0, x1, y1) => (x, y) => {
  const dx = x1 - x0, dy = y1 - y0;
  const t = Math.max(0, Math.min(1, ((x - x0) * dx + (y - y0) * dy) / (dx * dx + dy * dy)));
  const ex = x - x0 - t * dx, ey = y - y0 - t * dy;
  return Math.sqrt(ex * ex + ey * ey);
};
// Elliptical ring, optionally cut to one half-plane.
const ring = (cx, cy, rx, ry, keep) => (x, y) => {
  if (keep && !keep(x, y)) return Infinity;
  const ux = (x - cx) / rx, uy = (y - cy) / ry;
  const k = Math.sqrt(ux * ux + uy * uy);
  if (k < 1e-9) return Math.min(rx, ry);
  const gx = ux / rx, gy = uy / ry;
  return Math.abs(k - 1) * k / Math.sqrt(gx * gx + gy * gy);
};

// Cap height runs from y = 0 to y = 1; x starts at 0. Scaled into place below.
const GLYPHS = {
  L: { w: 0.55, parts: [seg(0, 0, 0, 1), seg(0, 1, 0.55, 1)] },
  I: { w: 0, parts: [seg(0, 0, 0, 1)] },
  Q: { w: 0.84, parts: [ring(0.42, 0.5, 0.42, 0.5), seg(0.54, 0.7, 0.86, 1.06)] },
  U: {
    w: 0.7,
    parts: [seg(0, 0, 0, 0.65), seg(0.7, 0, 0.7, 0.65),
      ring(0.35, 0.65, 0.35, 0.35, (x, y) => y >= 0.65)],
  },
  D: {
    w: 0.72,
    parts: [seg(0, 0, 0, 1), seg(0, 0, 0.22, 0), seg(0, 1, 0.22, 1),
      ring(0.22, 0.5, 0.5, 0.5, (x, y) => x >= 0.22)],
  },
};

const WORD = 'LIQUID';
const CAP = 0.4;                // cap height, in stage heights
const TOP = 0.22;
const INK_TOP = TOP - HALF - 0.01, INK_BOTTOM = TOP + 1.06 * CAP + HALF + 0.01; // no letter reaches past these
const GAP = 0.34;               // between stroke centres of neighbouring letters

const placed = (() => {
  const widths = [...WORD].map((c) => GLYPHS[c].w);
  const total = widths.reduce((a, b) => a + b, 0) + GAP * (WORD.length - 1);
  let pen = ASPECT / 2 - total * CAP / 2;
  return [...WORD].map((c, i) => {
    const at = { glyph: GLYPHS[c], x: pen };
    pen += (widths[i] + GAP) * CAP;
    return at;
  });
})();

/** Is this point (in stage heights) inside the headline? */
export function inHeadline(x, y) {
  const gy = (y - TOP) / CAP;
  for (const { glyph, x: left } of placed) {
    const gx = (x - left) / CAP;
    if (gx < -0.3 || gx > glyph.w + 0.3) continue;
    for (const part of glyph.parts) if (part(gx, gy) * CAP <= HALF) return true;
  }
  return false;
}

/** Small seeded generator (mulberry32), used for every random choice in the simulation. */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function lattice(spacing, out) {
  const rowH = spacing * Math.sqrt(3) / 2;
  let count = 0;
  for (let row = 0, y = rowH / 2; y < 1; row++, y += rowH) {
    if (y < INK_TOP || y > INK_BOTTOM) continue;
    for (let x = (row & 1 ? 1 : 0.5) * spacing; x < ASPECT; x += spacing) {
      if (inHeadline(x, y)) {
        if (out) out.push(x, y);
        count++;
      }
    }
  }
  return count;
}

/**
 * Exactly `n` rest positions filling the headline, in rest spacings, plus the
 * stage size in the same unit. More particles means a finer lattice, not bigger letters.
 */
export function layoutHeadline(n, seed) {
  let lo = 0.2 / Math.sqrt(n), hi = 4 / Math.sqrt(n);
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2;
    if (lattice(mid) >= n) lo = mid; else hi = mid;
  }
  const pts = [];
  lattice(lo, pts);
  const random = rng(seed);
  // The lattice can overshoot by a few points; drop random ones to land on n.
  for (let count = pts.length / 2; count > n; count--) {
    const k = Math.floor(random() * count);
    pts[2 * k] = pts[2 * count - 2];
    pts[2 * k + 1] = pts[2 * count - 1];
    pts.length -= 2;
  }
  const x = new Float32Array(n), y = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    x[i] = pts[2 * i] / lo;
    y[i] = pts[2 * i + 1] / lo;
  }
  return { x, y, width: ASPECT / lo, height: 1 / lo, random };
}
