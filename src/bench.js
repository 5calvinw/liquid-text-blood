// The benchmark. Physics only: nothing is drawn while it runs.
import { loadEngine, ENGINES } from './engines/index.js';
import { plan, seedEngine, applyScenario, TIMELINE } from './shared/scene.js';
import { measure } from './shared/diagnostics.js';
import { rng } from './shared/headline.js';
import { ITERATIONS, DT, H, DEFAULT_SEED } from './shared/params.js';
import { summarize, median, percentile, shuffle, hashBits } from './shared/stats.js';
import path from './shared/pointer-path.json';

export const PRESETS = {
  full: { counts: [1000, 2000, 4000, 8000, 16000], repeats: 5, warmup: 40, startups: 15, capacity: true },
  quick: { counts: [1000, 4000], repeats: 2, warmup: 20, startups: 5, capacity: false },
};
export const FRAME_BUDGET_MS = 1000 / 60;
const STARTUP_COUNT = 4000;
const CAPACITY_STEP = 1.04;

const breathe = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Replay the recorded scenario on a fresh engine and time every step. */
async function replay(id, count, warmup) {
  const layout = plan(count);
  const engine = await loadEngine(id, layout);
  seedEngine(engine, layout);
  // Warm up on the melt and drag, where all the code runs, then start over.
  for (let s = 0; s < warmup; s++) {
    applyScenario(engine, path, TIMELINE.melt + TIMELINE.meltFor + s);
    engine.step(ITERATIONS);
  }
  seedEngine(engine, plan(count));
  const times = new Float64Array(TIMELINE.end);
  let last = performance.now();
  for (let s = 0; s < TIMELINE.end; s++) {
    applyScenario(engine, path, s);
    const from = performance.now();
    engine.step(ITERATIONS);
    const to = performance.now();
    times[s] = to - from;
    // Let the page repaint its progress now and then, outside the timed part.
    if (to - last > 200) { await breathe(); last = performance.now(); }
  }
  return { times, bytes: engine.bytes, hash: hashBits(engine.state), end: measure(engine) };
}

/** Smallest step performance.now() can show on this page. */
function timerResolution() {
  let best = Infinity;
  for (let i = 0; i < 50; i++) {
    const a = performance.now();
    let b = a;
    while (b === a) b = performance.now();
    best = Math.min(best, b - a);
  }
  return best;
}

async function measureStartup(ids, runs, random, tick) {
  const samples = Object.fromEntries(ids.map((id) => [id, { load: [], firstStep: [], total: [] }]));
  const layout = plan(STARTUP_COUNT);
  for (let run = 0; run < runs; run++) {
    for (const id of shuffle(ids, random)) {
      // A new URL each time, so the module is fetched, compiled and run from scratch.
      const bust = `?startup=${run}-${Math.floor(random() * 1e9)}`;
      const t0 = performance.now();
      const engine = await loadEngine(id, layout, bust);
      const load = performance.now() - t0;
      seedEngine(engine, plan(STARTUP_COUNT));
      const t1 = performance.now();
      engine.step(ITERATIONS);
      const firstStep = performance.now() - t1;
      samples[id].load.push(load);
      samples[id].firstStep.push(firstStep);
      samples[id].total.push(load + firstStep);
      tick();
      await breathe();
    }
  }
  return Object.fromEntries(ids.map((id) => [id, {
    load: median(samples[id].load), firstStep: median(samples[id].firstStep),
    total: median(samples[id].total), totals: samples[id].total,
  }]));
}

/** Largest count, on a 4% ladder, whose p95 step fits the frame budget. Every rung is run. */
async function findCapacity(id, guess, warmup, tick) {
  const probes = [];
  const fits = async (count) => {
    const { times } = await replay(id, count, warmup);
    const p95 = percentile(times, 0.95);
    probes.push({ count, p95 });
    tick();
    return p95 <= FRAME_BUDGET_MS;
  };
  const round = (count) => Math.round(count / 50) * 50;
  let count = round(guess);
  if (await fits(count)) {
    for (let up = round(count * CAPACITY_STEP); await fits(up); up = round(up * CAPACITY_STEP)) count = up;
  } else {
    do count = round(count / CAPACITY_STEP); while (!await fits(count));
  }
  return { count, probes };
}

export async function runBenchmark({ preset = 'full', onProgress = () => {} } = {}) {
  const config = PRESETS[preset];
  const ids = Object.keys(ENGINES);
  const orderSeed = crypto.getRandomValues(new Uint32Array(1))[0];
  const random = rng(orderSeed);
  const total = ids.length * (config.counts.length * config.repeats + config.startups + (config.capacity ? 3 : 0));
  let done = 0;
  const tick = (label) => onProgress(Math.min(1, ++done / total), label);
  const started = new Date();

  onProgress(0, 'Measuring startup');
  const startup = await measureStartup(ids, config.startups, random, () => tick('Measuring startup'));

  const runs = [];
  for (let repeat = 0; repeat < config.repeats; repeat++) {
    for (const count of shuffle(config.counts, random)) {
      for (const id of shuffle(ids, random)) {
        const label = `${ENGINES[id].label}, ${count.toLocaleString('en')} particles`;
        onProgress(done / total, label);
        await breathe();
        const { times, bytes, hash, end } = await replay(id, count, config.warmup);
        runs.push({ engine: id, count, repeat, ...summarize(times), bytes, hash, end, times: Array.from(times) });
        tick(label);
      }
    }
  }

  const perf = config.counts.flatMap((count) => ids.map((id) => {
    const mine = runs.filter((r) => r.engine === id && r.count === count);
    return {
      engine: id, count, ...summarize(mine.flatMap((r) => r.times)),
      repeatMedians: mine.map((r) => r.median), bytes: mine[0].bytes, end: mine[0].end,
    };
  }));
  const agreement = config.counts.map((count) => {
    const hashes = (id) => new Set(runs.filter((r) => r.engine === id && r.count === count).map((r) => r.hash));
    const both = new Set([...hashes('js'), ...hashes('blood')]);
    return { count, jsAndBloodIdentical: both.size === 1, steps: TIMELINE.end };
  });

  let capacity = null;
  if (config.capacity) {
    capacity = {};
    const top = config.counts.at(-1);
    for (const id of shuffle(ids, random)) {
      onProgress(done / total, `${ENGINES[id].label}: finding the 60 FPS limit`);
      const { p95 } = perf.find((r) => r.engine === id && r.count === top);
      capacity[id] = await findCapacity(id, top * FRAME_BUDGET_MS / p95, config.warmup,
        () => tick(`${ENGINES[id].label}: finding the 60 FPS limit`));
    }
  }
  onProgress(1, 'Done');

  return {
    kind: 'liquid-typography-benchmark', version: 1, preset,
    date: started.toISOString(), seconds: (Date.now() - started) / 1000,
    environment: {
      userAgent: navigator.userAgent, logicalCores: navigator.hardwareConcurrency,
      crossOriginIsolated, timerResolutionMs: timerResolution(),
    },
    config: {
      ...config, seed: DEFAULT_SEED, orderSeed, stepsPerRun: TIMELINE.end, solverPasses: ITERATIONS,
      timestep: DT, kernelRadius: H, frameBudgetMs: FRAME_BUDGET_MS, startupCount: STARTUP_COUNT,
    },
    perf, agreement, capacity, startup,
    runOrder: runs.map(({ engine, count, repeat }) => ({ engine, count, repeat })),
    runs: runs.map(({ times, ...run }) => ({ ...run, times: times.map((t) => +t.toFixed(4)) })),
  };
}
