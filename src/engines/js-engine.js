// The fluid engine in plain JavaScript: position-based fluids on a uniform grid.
//
// Every arithmetic result goes through Math.fround, so each operation rounds to f32
// exactly as the f32 instructions in the WebAssembly build do. V8 and SpiderMonkey
// recognise the pattern and emit single-precision machine code for it. All arrays
// are typed, allocated once, and nothing is allocated while stepping.
const f = Math.fround;
const sqrt = Math.sqrt;

export async function createEngine({ n, cols, cells, slots, params: paramCount }) {
  const f32 = (len) => new Float32Array(len);
  const i32 = (len) => new Int32Array(len);
  const params = f32(paramCount);
  // Particle state in the caller's order: x, y, vx, vy, target x, target y, phase, density.
  const state = f32(8 * n);
  // Working copies in grid order, so neighbours are close in memory. `pos` is now, `old`
  // is the start of the step, `move` is scratch; all three hold x, y pairs.
  const pos = f32(2 * n), old = f32(2 * n), move = f32(2 * n);
  const lam = f32(n), dens = f32(n);
  const cell = i32(n), order = i32(n), start = i32(cells + 2);
  const first = i32(n + 1), list = i32(slots);

  // Forces, pointer and prediction; then a counting sort of particles into cells.
  function predict() {
    const dt = params[0], width = params[1], height = params[2], h = params[3];
    const grav = params[4], form2 = f(params[5] * 2), k = params[6], damp = params[7];
    const vmax = params[8], vmin = f(-vmax);
    const px = params[9], py = params[10], pvx = params[11], pvy = params[12];
    const r2max = f(params[13] * params[13]), pull = params[14];
    const inv = f(1 / h), invR2 = f(1 / r2max);
    const lo = f(0.5), hiX = f(width - lo), hiY = f(height - lo);
    const one = f(1), zero = f(0);

    start.fill(0);
    for (let i = 0; i < n; i++) {
      const at = i << 3;
      const xi = state[at], yi = state[at + 1];
      let u = state[at + 2], v = state[at + 3];
      let hold = f(form2 - state[at + 6]);
      if (hold < zero) hold = zero;
      if (hold > one) hold = one;
      const fx = f(hold * f(f(k * f(state[at + 4] - xi)) - f(damp * u)));
      const fy = f(f(hold * f(f(k * f(state[at + 5] - yi)) - f(damp * v))) + f(grav * f(one - hold)));
      u = f(u + f(dt * fx));
      v = f(v + f(dt * fy));
      if (pull > zero) {
        const dx = f(xi - px), dy = f(yi - py);
        const r2 = f(f(dx * dx) + f(dy * dy));
        if (r2 < r2max) {
          const w = f(pull * f(one - f(r2 * invR2)));
          u = f(u + f(w * f(pvx - u)));
          v = f(v + f(w * f(pvy - v)));
        }
      }
      if (u > vmax) u = vmax;
      if (u < vmin) u = vmin;
      if (v > vmax) v = vmax;
      if (v < vmin) v = vmin;
      let qx = f(xi + f(dt * u)), qy = f(yi + f(dt * v));
      if (qx < lo) qx = lo;
      if (qx > hiX) qx = hiX;
      if (qy < lo) qy = lo;
      if (qy > hiY) qy = hiY;
      // Predicted positions wait in `move` until the sort knows where they go.
      move[i << 1] = qx;
      move[(i << 1) + 1] = qy;
      // The grid has a one-cell border, so neighbour lookups need no edge checks.
      const c = (f(f(qx * inv) + one) | 0) + Math.imul(f(f(qy * inv) + one) | 0, cols) | 0;
      cell[i] = c;
      start[c + 2]++;
    }
    for (let c = 2, end = start.length; c < end; c++) start[c] += start[c - 1];
    for (let i = 0; i < n; i++) {
      const slot = start[cell[i] + 1]++;
      order[slot] = i;
      const to = slot << 1, from = i << 1, at = i << 3;
      pos[to] = move[from];
      pos[to + 1] = move[from + 1];
      old[to] = state[at];
      old[to + 1] = state[at + 1];
    }
  }

  // Neighbour lists (all j != i within h), from three runs of cells per particle.
  function findNeighbors() {
    const h = params[3], h2 = f(h * h), inv = f(1 / h), one = f(1);
    let count = 0;
    for (let i = 0; i < n; i++) {
      first[i] = count;
      const xi = pos[i << 1], yi = pos[(i << 1) + 1];
      const mid = (f(f(xi * inv) + one) | 0) + Math.imul(f(f(yi * inv) + one) | 0, cols) | 0;
      for (let row = -1; row <= 1; row++) {
        const c = mid + Math.imul(row, cols) | 0;
        const end = start[c + 2];
        for (let j = start[c - 1]; j < end; j++) {
          const dx = f(xi - pos[j << 1]), dy = f(yi - pos[(j << 1) + 1]);
          if (f(f(dx * dx) + f(dy * dy)) < h2 && j !== i && count < slots) {
            list[count] = j;
            count = count + 1 | 0;
          }
        }
      }
    }
    first[n] = count;
    return count;
  }

  // Density constraint at each particle, and the multiplier that would correct it.
  function solveLambda() {
    const h = params[3], h2 = f(h * h), h6 = f(f(h2 * h2) * h2), one = f(1);
    const invRho0 = f(one / params[15]), g2 = f(params[16] * params[16]);
    const floor = f(-params[17]), relax = params[18], tiny = f(1e-6);
    for (let i = 0; i < n; i++) {
      const xi = pos[i << 1], yi = pos[(i << 1) + 1], end = first[i + 1];
      let sum = h6, gx = f(0), gy = f(0), gg = f(0);
      for (let k = first[i]; k < end; k++) {
        const j = list[k];
        const dx = f(xi - pos[j << 1]), dy = f(yi - pos[(j << 1) + 1]);
        const r2 = f(f(dx * dx) + f(dy * dy));
        if (r2 < h2) {
          const w = f(h2 - r2);
          const r = f(sqrt(r2));
          const t = f(h - r);
          const t2 = f(t * t);
          const s = f(t2 / f(r + tiny));
          sum = f(sum + f(f(w * w) * w));
          gx = f(gx + f(s * dx));
          gy = f(gy + f(s * dy));
          gg = f(gg + f(t2 * t2));
        }
      }
      const d = f(sum * invRho0);
      let c = f(d - one);
      if (c < floor) c = floor;
      dens[i] = d;
      const grad = f(f(f(gx * gx) + f(gy * gy)) + gg);
      lam[i] = f(c / f(f(g2 * grad) + relax));
    }
  }

  // Move every particle by its share of the corrections (Jacobi: read all, then write).
  function solvePosition() {
    const h = params[3], h2 = f(h * h), g = params[16], tiny = f(1e-6);
    const lo = f(0.5), hiX = f(params[1] - lo), hiY = f(params[2] - lo);
    for (let i = 0; i < n; i++) {
      const xi = pos[i << 1], yi = pos[(i << 1) + 1], li = lam[i], end = first[i + 1];
      let mx = f(0), my = f(0);
      for (let k = first[i]; k < end; k++) {
        const j = list[k];
        const dx = f(xi - pos[j << 1]), dy = f(yi - pos[(j << 1) + 1]);
        const r2 = f(f(dx * dx) + f(dy * dy));
        if (r2 < h2) {
          const r = f(sqrt(r2));
          const t = f(h - r);
          const s = f(f(f(li + lam[j]) * f(t * t)) / f(r + tiny));
          mx = f(mx + f(s * dx));
          my = f(my + f(s * dy));
        }
      }
      move[i << 1] = f(g * mx);
      move[(i << 1) + 1] = f(g * my);
    }
    for (let i = 0, end = n << 1; i < end; i += 2) {
      let qx = f(pos[i] + move[i]), qy = f(pos[i + 1] + move[i + 1]);
      if (qx < lo) qx = lo;
      if (qx > hiX) qx = hiX;
      if (qy < lo) qy = lo;
      if (qy > hiY) qy = hiY;
      pos[i] = qx;
      pos[i + 1] = qy;
    }
  }

  // New velocities from the distance moved, smoothed over neighbours, back in caller order.
  function finish() {
    const h = params[3], h2 = f(h * h), one = f(1), invDt = f(one / params[0]);
    const visc = f(params[19] / params[15]);
    for (let i = 0, end = n << 1; i < end; i++) move[i] = f(f(pos[i] - old[i]) * invDt);
    for (let i = 0; i < n; i++) {
      const xi = pos[i << 1], yi = pos[(i << 1) + 1], u = move[i << 1], v = move[(i << 1) + 1], end = first[i + 1];
      let mx = f(0), my = f(0);
      for (let k = first[i]; k < end; k++) {
        const j = list[k];
        const dx = f(xi - pos[j << 1]), dy = f(yi - pos[(j << 1) + 1]);
        const r2 = f(f(dx * dx) + f(dy * dy));
        if (r2 < h2) {
          const w = f(h2 - r2);
          const w3 = f(f(w * w) * w);
          mx = f(mx + f(w3 * f(move[j << 1] - u)));
          my = f(my + f(w3 * f(move[(j << 1) + 1] - v)));
        }
      }
      const to = order[i] << 3;
      state[to] = xi;
      state[to + 1] = yi;
      state[to + 2] = f(u + f(visc * mx));
      state[to + 3] = f(v + f(visc * my));
      state[to + 7] = dens[i];
    }
  }

  return {
    n, params, state,
    /** Advance one timestep; returns how many neighbour pairs were found. */
    step(iterations) {
      predict();
      const pairs = findNeighbors();
      for (let it = 0; it < iterations; it++) {
        solveLambda();
        solvePosition();
      }
      finish();
      return pairs;
    },
    bytes: 4 * (paramCount + 16 * n + 2 * n + (cells + 2) + (n + 1) + slots),
  };
}
