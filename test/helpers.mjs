import { readFileSync } from 'node:fs';
import { wrap } from '../src/engines/blood-engine.js';
import { createEngine as createJs } from '../src/engines/js-engine.js';
import { createEngine as createF64 } from '../dist/engine-js-f64.js';
import { plan, seedEngine, applyScenario } from '../src/shared/scene.js';
import { ITERATIONS } from '../src/shared/params.js';

export const path = JSON.parse(readFileSync(new URL('../src/shared/pointer-path.json', import.meta.url)));
export const wasmFile = (name) => new URL(`../dist/${name}`, import.meta.url);
const compile = (name) => new WebAssembly.Module(readFileSync(wasmFile(name)));
export const modules = { blood: compile('liquid-scalar.wasm'), 'blood-simd': compile('liquid-simd.wasm') };

/** A freshly seeded engine at the start of the scenario. */
export async function start(id, count, seed) {
  const layout = plan(count, seed);
  const { n, cols, cells, slots, params } = layout;
  const engine = id === 'js' ? await createJs(layout) : id === 'js-f64' ? await createF64(layout)
    : wrap(new WebAssembly.Instance(modules[id]).exports, n, cols, cells, slots, params);
  seedEngine(engine, layout);
  return { ...engine, layout };
}
export function advance(engine, step) {
  applyScenario(engine, path, step);
  return engine.step(ITERATIONS);
}
export function largestGap(a, b, field) {
  let gap = 0;
  for (let i = field; i < a.state.length; i += 8) gap = Math.max(gap, Math.abs(a.state[i] - b.state[i]));
  return gap;
}
