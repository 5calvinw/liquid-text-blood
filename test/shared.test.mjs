import assert from 'node:assert/strict';
import test from 'node:test';
import { layoutHeadline } from '../src/shared/headline.js';
import { DEFAULT_SEED, H, restDensity } from '../src/shared/params.js';
import { TIMELINE, formAt } from '../src/shared/scene.js';
import { hashBits, percentile, verdict } from '../src/shared/stats.js';
import { path } from './helpers.mjs';

test('the headline gets exactly the requested particles, fully on stage', () => {
  for (const n of [500, 1000, 4000, 16000]) {
    const { x, y, width, height } = layoutHeadline(n, DEFAULT_SEED);
    assert.equal(x.length, n);
    assert.ok(Math.min(...x) > width * 0.02 && Math.max(...x) < width * 0.98, `${n} fits across`);
    assert.ok(Math.min(...y) > height * 0.02 && Math.max(...y) < height * 0.98, `${n} fits down`);
  }
});

test('the same seed always gives the same layout', () => {
  assert.equal(hashBits(layoutHeadline(3000, 7).x), hashBits(layoutHeadline(3000, 7).x));
});

test('rest density counts the particle itself and its lattice neighbours', () => {
  assert.ok(restDensity(H) > H ** 6);
  assert.equal(restDensity(0.9), 0.9 ** 2 * 0.9 ** 2 * 0.9 ** 2);
});

test('the recorded path covers the whole scenario and drags through the melted goo', () => {
  assert.equal(path.length, TIMELINE.end);
  const down = path.flatMap((s, i) => (s ? [i] : []));
  assert.ok(down.length > 100);
  assert.ok(down[0] >= TIMELINE.melt + TIMELINE.meltFor && down.at(-1) < TIMELINE.reform);
  assert.equal(formAt(0), 1);
  assert.equal(formAt(down[0]), 0);
  assert.equal(formAt(TIMELINE.end - 1), 1);
});

test('percentiles use the nearest rank', () => {
  const values = Array.from({ length: 100 }, (_, i) => 100 - i);
  assert.deepEqual([0.5, 0.95, 0.99].map((q) => percentile(values, q)), [50, 95, 99]);
});

test('overlapping repeats or tiny gaps are called ties', () => {
  assert.equal(verdict([1, 2, 3], [2.5, 3, 4]).result, 'tie');
  assert.equal(verdict([1, 1, 1], [1.01, 1.02, 1.01]).result, 'tie');
  assert.equal(verdict([3, 3.1, 3.2], [1, 1.1, 1.2]).result, 'second');
  assert.equal(verdict([1, 1.1, 1.2], [3, 3.1, 3.2]).result, 'first');
});
