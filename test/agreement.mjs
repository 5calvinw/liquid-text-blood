// How closely the engines agree. Used by the tests and by scripts/report.mjs.
import { measure } from '../src/shared/diagnostics.js';
import { TIMELINE } from '../src/shared/scene.js';
import { advance, largestGap, start } from './helpers.mjs';

export const LONG = { count: 2000, steps: 1200, seeds: 6 };
const IDS = ['js', 'blood', 'blood-simd', 'js-f64'];

/** Mean energy and density per particle over the scenario played four times without a reset. */
async function averages(id, seed) {
  const engine = await start(id, LONG.count, seed);
  let energy = 0, density = 0, samples = 0;
  for (let s = 0; s < LONG.steps; s++) {
    advance(engine, s % TIMELINE.end);
    if (s % 10 === 9) {
      const m = measure(engine);
      energy += m.energy; density += m.density; samples++;
    }
  }
  return { energy: energy / samples, density: density / samples };
}

/**
 * Long-run averages over several seeds. The motion is chaotic, so one seed alone moves the
 * energy by several percent; averaging shows whether an engine is really biased.
 * JavaScript runs only the first seed, where it has to equal Blood exactly.
 */
export async function longRun() {
  const mean = (runs, key) => runs.reduce((sum, r) => sum + r[key], 0) / runs.length;
  const means = {}, spread = {};
  let firstBlood;
  for (const id of ['blood', 'blood-simd', 'js-f64']) {
    const runs = [];
    for (let seed = 1; seed <= LONG.seeds; seed++) runs.push(await averages(id, seed));
    means[id] = { energy: mean(runs, 'energy'), density: mean(runs, 'density') };
    if (id !== 'blood') continue;
    firstBlood = runs[0];
    for (const key of ['energy', 'density']) {
      const v = runs.map((r) => r[key]);
      spread[key] = (Math.max(...v) - Math.min(...v)) / means.blood[key];
    }
  }
  return { means, spread, firstBlood, firstJs: await averages('js', 1) };
}

/** Largest difference in any x or y from the JavaScript engine after a few steps. */
export async function earlyGaps(steps = 3) {
  const engines = await Promise.all(IDS.map((id) => start(id, LONG.count)));
  for (let s = 0; s < steps; s++) for (const e of engines) advance(e, s);
  return Object.fromEntries(IDS.map((id, i) => [id,
    Math.max(largestGap(engines[0], engines[i], 0), largestGap(engines[0], engines[i], 1))]));
}
