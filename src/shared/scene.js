// Everything about a run that is not physics: where particles start, how the
// headline melts and re-forms, and the pointer. Both engines are driven by this file.
import { P, PARAM_COUNT, H, NEIGHBOR_SLOTS, DEFAULT_SEED, FIRM, SOFT, writeDefaults } from './params.js';
import { layoutHeadline } from './headline.js';

/** Array sizes for `n` particles. Engines allocate from this and never again. */
export function plan(n, seed = DEFAULT_SEED) {
  const layout = layoutHeadline(n, seed);
  const cols = Math.ceil(layout.width / H) + 2;
  const rows = Math.ceil(layout.height / H) + 2;
  return { n, cols, rows, cells: cols * rows, slots: n * NEIGHBOR_SLOTS, params: PARAM_COUNT, layout };
}

/** Put an engine's particles on the headline, at rest, with a small seeded jitter. */
export function seedEngine(engine, { layout, n }) {
  const { state, params } = engine;
  const { random } = layout;
  writeDefaults(params, layout.width, layout.height);
  for (let i = 0; i < n; i++) {
    const at = i * 8;
    state[at + 4] = layout.x[i];
    state[at + 5] = layout.y[i];
    state[at] = layout.x[i] + (random() - 0.5) * 0.1;
    state[at + 1] = layout.y[i] + (random() - 0.5) * 0.1;
    state[at + 2] = 0;
    state[at + 3] = 0;
    // When this particle lets go: the foot of each letter first, unevenly along the word.
    const u = layout.x[i] / layout.width, v = layout.y[i] / layout.height;
    const wave = 0.5 + 0.25 * Math.sin(u * 23) + 0.25 * Math.sin(u * 57 + 1.7);
    state[at + 6] = Math.min(1, Math.max(0, 0.55 * ((v - 0.14) / 0.6) + 0.35 * wave + 0.1 * random()));
    state[at + 7] = 0;
  }
  params[P.FORM] = 1;
}

/** Pointer in stage fractions (0..1 across and down); velocity in stage heights per second. */
export function setPointer(engine, down, u, v, du, dv) {
  const p = engine.params;
  const height = p[P.HEIGHT];
  p[P.PTR_X] = u * p[P.WIDTH];
  p[P.PTR_Y] = v * height;
  p[P.PTR_VX] = du * height;
  p[P.PTR_VY] = dv * height;
  p[P.PTR_PULL] = down ? 0.55 : 0;
}

/**
 * How solid the headline is (1 letters, 0 liquid) and how soft the liquid is (0 to 1).
 * Without softening, particles jam against each other and the letters never quite close.
 */
export function setForm(engine, form, softness) {
  engine.params[P.FORM] = form;
  engine.params[P.RELAX] = FIRM + (SOFT - FIRM) * softness;
}

/** Benchmark timeline, in steps: hold, melt, get dragged through, re-form, settle. */
export const TIMELINE = { melt: 20, meltFor: 50, reform: 210, reformFor: 50, firmFor: 25, end: 300 };

export function formAt(step) {
  const t = TIMELINE;
  if (step < t.melt) return 1;
  if (step < t.melt + t.meltFor) return 1 - (step - t.melt) / t.meltFor;
  if (step < t.reform) return 0;
  return Math.min(1, (step - t.reform) / t.reformFor);
}

/** Softness of the same timeline: full while re-forming, gone soon after. */
export function softnessAt(step) {
  const { reform, reformFor, firmFor } = TIMELINE;
  if (step < reform) return 0;
  return Math.min(1, Math.max(0, 1 - (step - reform - reformFor) / firmFor));
}

/** Drive one step of the recorded scenario. `path` holds one pointer sample per step. */
export function applyScenario(engine, path, step) {
  setForm(engine, formAt(step), softnessAt(step));
  const s = path[step];
  if (s) setPointer(engine, s[0] === 1, s[1], s[2], s[3], s[4]);
  else setPointer(engine, false, 0, 0, 0, 0);
}
