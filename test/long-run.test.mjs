import assert from 'node:assert/strict';
import test from 'node:test';
import { longRun } from './agreement.mjs';

test('every engine keeps the same energy and density over long runs', async () => {
  const { means, firstBlood, firstJs } = await longRun();
  assert.deepEqual(firstJs, firstBlood);
  for (const [id, m] of Object.entries(means)) {
    assert.ok(Number.isFinite(m.energy), `${id} stays finite`);
    assert.ok(Math.abs(m.energy / means.blood.energy - 1) < 0.05, `${id} energy ${m.energy} vs ${means.blood.energy}`);
    assert.ok(Math.abs(m.density / means.blood.density - 1) < 0.01, `${id} density ${m.density} vs ${means.blood.density}`);
  }
});
