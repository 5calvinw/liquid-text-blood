// How closely the engines agree. Used by the tests and by scripts/report.mjs.
import { measure } from '../src/shared/diagnostics.js';
import { TIMELINE } from '../src/shared/scene.js';
import { advance, largestGap, start } from './helpers.mjs';

export const LONG = { count: 2000, steps: 1200, rounds: 4 };
const IDS = ['js', 'blood', 'blood-simd', 'js-f64'];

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

/** Mean energy and density per particle over the scenario played four times without a reset. */
export async function longRun() {
  const means = {};
  for (const id of IDS) means[id] = await averages(id);
  return means;
}

/** The same averages for one engine from different seeds: how much chaos alone moves them. */
export async function seedSpread(seeds = 8) {
  const runs = [];
  for (let seed = 1; seed <= seeds; seed++) runs.push(await averages('blood', seed));
  const spread = (key) => {
    const v = runs.map((r) => r[key]);
    return (Math.max(...v) - Math.min(...v)) / (v.reduce((a, b) => a + b) / v.length);
  };
  return { seeds, energy: spread('energy'), density: spread('density') };
}

/** Largest difference in any x or y from the JavaScript engine after a few steps. */
export async function earlyGaps(steps = 3) {
  const engines = await Promise.all(IDS.map((id) => start(id, LONG.count)));
  for (let s = 0; s < steps; s++) for (const e of engines) advance(e, s);
  return Object.fromEntries(IDS.map((id, i) => [id,
    Math.max(largestGap(engines[0], engines[i], 0), largestGap(engines[0], engines[i], 1))]));
}
