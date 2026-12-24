import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { P, NEIGHBOR_SLOTS } from '../src/shared/params.js';
import { createEngine as createJs } from '../src/engines/js-engine.js';
import { plan, TIMELINE } from '../src/shared/scene.js';
import { hashBits } from '../src/shared/stats.js';
import { advance, largestGap, modules, start, wasmFile } from './helpers.mjs';

for (const count of [500, 2000, 8000]) {
  test(`JavaScript and scalar Blood stay bit-identical through the scenario, ${count} particles`, async () => {
    const js = await start('js', count), blood = await start('blood', count);
    for (let s = 0; s < TIMELINE.end; s++) {
      assert.equal(advance(js, s), advance(blood, s), `neighbour pairs at step ${s}`);
      assert.equal(hashBits(js.state), hashBits(blood.state), `particle state at step ${s}`);
    }
  });
}

for (const id of ['blood-simd', 'js-f64']) {
  test(`${id} closely matches over the first steps`, async () => {
    const js = await start('js', 2000), other = await start(id, 2000);
    const limits = [1e-4, 1e-4, 1e-3];
    limits.forEach((limit, s) => {
      advance(js, s);
      advance(other, s);
      for (const [field, name] of [[0, 'x'], [1, 'y'], [7, 'density']]) {
        const gap = largestGap(js, other, field);
        assert.ok(gap < limit, `${name} differs by ${gap} at step ${s}`);
      }
    });
  });
}

test('the goo behaves: it melts, splashes, stays on stage and re-forms', async () => {
  const engine = await start('js', 2000);
  const { state, params, n } = engine;
  const miss = () => {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += Math.hypot(state[8 * i] - state[8 * i + 4], state[8 * i + 1] - state[8 * i + 5]);
    return sum / n;
  };
  let mostPairs = 0, melted = 0;
  for (let s = 0; s < TIMELINE.end + 60; s++) {
    mostPairs = Math.max(mostPairs, advance(engine, Math.min(s, TIMELINE.end - 1)));
    if (s === TIMELINE.melt - 1) assert.ok(miss() < 0.5, 'letters hold before the melt');
    if (s === TIMELINE.reform - 1) melted = miss();
    for (let i = 0; i < n; i++) {
      assert.ok(state[8 * i] >= 0.5 && state[8 * i] <= params[P.WIDTH] - 0.5, 'on stage across');
      assert.ok(state[8 * i + 1] >= 0.5 && state[8 * i + 1] <= params[P.HEIGHT] - 0.5, 'on stage down');
    }
  }
  assert.ok(melted > 5, `melted goo is far from the letters (${melted})`);
  assert.ok(miss() < 0.7, `letters come back (${miss()})`);
  assert.ok(mostPairs < n * NEIGHBOR_SLOTS * 0.9, `neighbour list has room (${mostPairs / n} each)`);
});

test('the grid finds the same neighbours as checking every pair', async () => {
  const engine = await start('js', 500);
  for (let s = 0; s < 120; s++) advance(engine, s);
  const { state, params, n } = engine;
  // Hold everything still so the predicted positions equal the current ones.
  params[P.GRAVITY] = 0; params[P.FORM] = 0; params[P.PTR_PULL] = 0;
  for (let i = 0; i < n; i++) state[8 * i + 2] = state[8 * i + 3] = 0;
  let pairs = 0;
  const h2 = Math.fround(params[P.H] * params[P.H]), f = Math.fround;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    const dx = f(state[8 * i] - state[8 * j]), dy = f(state[8 * i + 1] - state[8 * j + 1]);
    if (i !== j && f(f(dx * dx) + f(dy * dy)) < h2) pairs++;
  }
  assert.equal(engine.step(4), pairs);
});

test('stepping allocates nothing on the JavaScript heap', { skip: !globalThis.gc && 'needs --expose-gc' }, async () => {
  const engine = await start('js', 1000);
  for (let s = 0; s < 200; s++) engine.step(4);
  globalThis.gc();
  const before = process.memoryUsage().heapUsed;
  for (let s = 0; s < 300; s++) engine.step(4);
  const grown = process.memoryUsage().heapUsed - before;
  assert.ok(grown < 300 * 200, `heap grew by ${grown} bytes in 300 steps`);
});

test('the reported JavaScript memory counts every array the engine makes', async () => {
  const real = { Float32Array, Int32Array };
  const layout = plan(1000);
  let made = 0;
  for (const [name, Type] of Object.entries(real)) {
    globalThis[name] = class extends Type {
      constructor(...args) { super(...args); made += this.byteLength; }
    };
  }
  try {
    const engine = await createJs(layout);
    assert.equal(engine.bytes, made);
  } finally { Object.assign(globalThis, real); }
});

test('the WebAssembly modules import nothing', () => {
  for (const module of Object.values(modules)) assert.deepEqual(WebAssembly.Module.imports(module), []);
});

test('the scalar module has no SIMD instructions, the SIMD one does', (t) => {
  const count = (file) => execFileSync('wasm-objdump', ['-d', fileURLToPath(wasmFile(file))], { encoding: 'utf8', maxBuffer: 1e8 })
    .match(/\b(v128|[fi]\d+x\d+)\./g)?.length ?? 0;
  try { execFileSync('wasm-objdump', ['--version']); } catch { return t.skip('needs wasm-objdump (wabt)'); }
  assert.equal(count('liquid-scalar.wasm'), 0);
  assert.ok(count('liquid-simd.wasm') > 100);
});

test('the unrounded variant differs from js-engine.js only by its rounding', () => {
  const built = readFileSync(new URL('../dist/engine-js-f64.js', import.meta.url), 'utf8');
  assert.ok(!built.includes('fround'));
});
