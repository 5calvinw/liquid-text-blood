// Turns results/*.json and dist/build-info.json into results/summary.json (shown on the page)
// and README.md. Every number in either comes from those files or is measured here.
import { copyFileSync, readFileSync, writeFileSync } from 'node:fs';
import { earlyGaps, longRun, LONG } from '../test/agreement.mjs';
import { verdict } from '../src/shared/stats.js';
import {
  asMarkdown, capacityTable, extraTable, mainTable, memoryTable, sharedTable, sizeTable, startupTable, tuningTable,
} from '../src/report-view.js';

const read = (path) => JSON.parse(readFileSync(new URL(`../${path}`, import.meta.url), 'utf8'));
const build = read('dist/build-info.json');
const full = ['chrome', 'firefox'].map((id) => read(`results/${id}.json`));
const results = full.map(({ runs, runOrder, ...rest }) => rest);
for (const r of results) if (r.preset !== 'full') throw new Error(`${r.name} results are from the ${r.preset} preset`);
const before = read('results/v1.json');
const gaps = await earlyGaps(), { means, spread, firstBlood, firstJs } = await longRun();
if (firstJs.energy !== firstBlood.energy) throw new Error('JavaScript and Blood disagree over a long run');

const num = (v) => v.toLocaleString('en');
// One decimal for clear gaps, two for small ones, so 1.05× never reads as 1.0× or 1.1×.
const x = (v) => `${v.toFixed(v < 1.2 ? 2 : 1)}×`;
const range = (values) => {
  const [lo, hi] = [Math.min(...values), Math.max(...values)];
  return x(lo) === x(hi) ? x(lo) : `${x(lo).slice(0, -1)}–${x(hi)}`;
};
const against = (r, a, b) => r.config.counts.map((count) => {
  const of = (id) => r.perf.find((p) => p.engine === id && p.count === count).repeatMedians;
  return { count, ...verdict(of(a), of(b)) };
});
// Say who won, in words, from the data.
function sentence(r, a, b, nameA, nameB) {
  const rows = against(r, a, b);
  const wins = rows.filter((v) => v.result === 'second'), losses = rows.filter((v) => v.result === 'first');
  const ties = rows.filter((v) => v.result === 'tie');
  const list = (vs) => vs.map((v) => num(v.count)).join(', ');
  const parts = [];
  if (wins.length) parts.push(`${nameB} is ${range(wins.map((v) => v.ratio))} faster than ${nameA}${wins.length < rows.length ? ` at ${list(wins)} particles` : ''}`);
  if (losses.length) parts.push(`${nameA} is ${range(losses.map((v) => 1 / v.ratio))} faster than ${nameB}${losses.length < rows.length ? ` at ${list(losses)} particles` : ''}`);
  if (ties.length) parts.push(ties.length === rows.length ? `${nameA} and ${nameB} tie` : `they tie at ${list(ties)}`);
  return parts.join('; ');
}
const { js, blood } = build.sizes.engines;
const pct = (id, key) => `${(Math.abs(means[id][key] / means.blood[key] - 1) * 100).toFixed(2)}%`;
const identical = results.every((r) => r.agreement.every((a) => a.jsAndBloodIdentical));
if (!identical) throw new Error('JavaScript and Blood ended a run with different particles');
const cfg = results[0].config;
const samples = cfg.repeats * cfg.stepsPerRun;

const ms = (v) => `${v.toFixed(1)} ms`;
const startupLine = `Startup to the end of the first step: ${results.map(({ name, startup: s }) => `${ms(s.blood.total)} for Blood and ${ms(s.js.total)} for JavaScript in ${name}`).join(', ')}. JavaScript loads faster (${results.map(({ name, startup: s }) => `${ms(s.js.load)} against ${ms(s.blood.load)} in ${name}`).join(', ')}), but its first step runs before the browser has optimised it.`;
if (!results.every(({ startup: s }) => s.js.load < s.blood.load && s.js.firstStep > s.blood.firstStep)) throw new Error('Rewrite startupLine: it no longer matches the data');
const mib = (bytes) => (bytes / 1048576).toFixed(2);
const memory = (id, count) => results[0].perf.find((p) => p.engine === id && p.count === count).bytes / 1048576;
const [fewest, most] = [cfg.counts[0], cfg.counts.at(-1)];
if (memory('js', most) >= memory('blood', most)) throw new Error('Rewrite memoryLine: it no longer matches the data');
const memoryLine = `Memory: JavaScript uses less, ${memory('js', fewest).toFixed(2)} against ${memory('blood', fewest).toFixed(2)} MiB at ${num(fewest)} particles and ${memory('js', most).toFixed(2)} against ${memory('blood', most).toFixed(2)} MiB at ${num(most)}.`;

const notes = {
  headline: [
    `Speed: ${results.map((r) => `in ${r.name}, ${sentence(r, 'js', 'blood', 'JavaScript', 'Blood')}`).join(', and ')}.`,
    `Rounding: much of that gap is the price of f32 in JavaScript. Without the rounding calls, ${results.map((r) => `in ${r.name}, ${sentence(r, 'js-f64', 'blood', 'JavaScript', 'Blood')}`).join(', and ')}.`,
    `Size: JavaScript is smaller, at ${num(js.gzip)} bytes gzipped against ${num(blood.gzip)} for Blood (${x(blood.gzip / js.gzip)}).`,
    startupLine, memoryLine,
  ],
  capacity: 'This covers physics only. Drawing and the rest of the page need part of the same 16.67 ms, so a real page fits fewer. Each count was run once, so treat gaps under about 10% as noise.',
  size: `Neither engine includes the shared code below. After \`blood build\`, \`scripts/shrink.mjs\` runs Binaryen over each module: it drops exports the page never calls (the allocator and runtime go with them) and the code that records where a check failed. The checks themselves stay. That takes the scalar module from ${num(build.linked['liquid-scalar.wasm'])} to ${num(build.sizes.parts['liquid-scalar.wasm'].raw)} bytes. Much of the rest checks the 11 buffers on entry and every index after that.`,
  tuning: `Both engines got the same new algorithm: a kernel without square roots or divisions, and pair gradients that are stored and reused instead of worked out twice. So JavaScript gained speed too. Blood SIMD also got a vectorised neighbour search and faster loads. The size gains are Blood’s alone. The cost is memory for the stored gradients: at 8,000 particles JavaScript went from ${mib(before.memory.js)} to ${memory('js', 8000).toFixed(2)} MiB and Blood from ${mib(before.memory.blood)} to ${memory('blood', 8000).toFixed(2)} MiB. The first version is tagged \`v1-baseline\`.`,
  agreement: [
    `JavaScript and scalar Blood are bit-identical. After ${cfg.stepsPerRun} steps, every run at every count in both browsers ended with the same bits. The tests also compare every step at 500, 2,000 and 8,000 particles.`,
    `Blood SIMD adds neighbours in a different order, so it drifts by rounding. After 3 steps the largest position difference is ${gaps['blood-simd'].toExponential(1)} particle spacings (JavaScript without rounding: ${gaps['js-f64'].toExponential(1)}). The motion is chaotic, so single particles then part ways.`,
    `Averaged over ${num(LONG.steps)} steps at ${num(LONG.count)} particles and ${LONG.seeds} random seeds, against scalar Blood: Blood SIMD differs by ${pct('blood-simd', 'energy')} in total energy and ${pct('blood-simd', 'density')} in density, JavaScript without rounding by ${pct('js-f64', 'energy')} and ${pct('js-f64', 'density')}. JavaScript matches scalar Blood exactly. For scale, changing only the seed spreads one engine’s averages over ${(spread.energy * 100).toFixed(1)}% in energy and ${(spread.density * 100).toFixed(2)}% in density.`,
  ],
  caveats: [
    'JavaScript has no f32 arithmetic. Matching f32 means wrapping every operation in `Math.fround`, which few people would do in a real project. The main table keeps it because both engines then do exactly the same work; the "JavaScript, no rounding" rows show the same code without it, computing in f64 and storing f32.',
    `Against scalar Blood, SIMD handles four neighbours at once but is nowhere near four times faster (${results.map((r) => `${r.name}: ${sentence(r, 'blood', 'blood-simd', 'scalar', 'SIMD')}`).join('; ')}). WebAssembly has no gather instruction, so neighbours still load one by one.`,
    'Bounds checks are on in both engines. Blood’s integer overflow checks are off in the hot loops (`@overflow(wrap)`) to match JavaScript’s `| 0`.',
    'Results come from one shared virtual machine with 4 virtual cores. Expect different numbers on a laptop or phone, and some noise in p99.',
    'Both browsers ran headless for the benchmark. It draws nothing, so graphics speed is not measured.',
    'Startup was measured over localhost, so download time is close to zero. On a slow network the size table matters more.',
    'Memory counts simulation buffers only, not compiled code or the browser’s own overhead.',
    'The pointer path was recorded from the page’s real pointer events, but a script moved the mouse.',
    'A win is only called when every repeat of one engine beats every repeat of the other and the medians differ by at least 3%. Anything else is a tie.',
    'Blood is pre-alpha. Another version may give different results. Safari was not tested.',
  ],
};
const commands = `# Blood ${build.blood.split(' ')[1]}: read the installer, then run it
curl -fsSLO https://github.com/anomalyco/blood/raw/HEAD/tools/install/install.sh
sh install.sh --version ${build.blood.split(' ')[1]}

# Clang and wasm-ld 21, without sudo (Ubuntu 26.04)
apt-get download clang-21 lld-21 libclang-common-21-dev libclang1-21
for deb in *.deb; do dpkg-deb -x "$deb" ~/.local/opt/llvm-21; done

# The project
pnpm install
pnpm exec playwright install chromium firefox
pnpm build    # both .wasm files, minified JavaScript, sizes
pnpm test     # every check, about a minute
pnpm bench    # Chrome, then Firefox, about five minutes each
pnpm report   # rewrites README.md and results/summary.json
pnpm build    # puts the new results on the page
pnpm serve    # http://127.0.0.1:4173/`;

const environment = [
  ['CPU', `${build.machine.cpu}, ${build.machine.cores} virtual cores`],
  ['OS', `${build.machine.os}, Linux ${build.machine.kernel}`],
  ['Browsers', results.map((r) => `${r.name} ${r.browserVersion}`).join(', ') + ' (Playwright builds, headless)'],
  ['Blood', build.blood],
  ['Clang', build.clang],
  ['wasm-ld', build.wasmLd],
  ['Binaryen', `${build.binaryen}, both modules, \`-O3\` after trimming`],
  ['Scalar build', `\`${build.flags['liquid-scalar.wasm']}\``],
  ['SIMD build', `\`${build.flags['liquid-simd.wasm']}\``],
  ['JavaScript build', `esbuild ${build.esbuild}, \`--minify --format=esm --target=es2022\``],
  ['Date', results.map((r) => `${r.name} ${r.date.slice(0, 16).replace('T', ' ')} UTC`).join(', ')],
  ['Runs', `${cfg.repeats} repeats of ${cfg.stepsPerRun} steps per engine and count (${num(samples)} timed steps), after ${cfg.warmup} warm-up steps each. Engine and count order shuffled every repeat.`],
  ['Physics', `${cfg.solverPasses} solver passes, 1/60 s timestep, kernel radius ${cfg.kernelRadius} spacings, seed 0x${cfg.seed.toString(16)}, single thread`],
  ['Clock', results.map((r) => `${r.name} ${(r.environment.timerResolutionMs * 1000).toFixed(0)} µs`).join(', ') + ' resolution (cross-origin isolated)'],
];
const strip = (r) => ({ ...r, perf: r.perf.map(({ end, ...p }) => p) });
writeFileSync(new URL('../results/summary.json', import.meta.url),
  JSON.stringify({ results: results.map(strip), build, before, notes, environment, commands }) + '\n');
copyFileSync(new URL('../dist/build-info.json', import.meta.url), new URL('../results/build-info.json', import.meta.url));

const bullets = (items) => items.map((t) => `- ${t}`).join('\n');
writeFileSync(new URL('../README.md', import.meta.url), `<!-- Generated by scripts/report.mjs. Edit that file, then run \`pnpm report\`. -->
# Liquid Typography: JS vs Blood

A headline melts into goo, splashes when you drag it, then pulls itself back into letters. The same
fluid simulation runs in two engines: plain JavaScript, and [Blood](https://github.com/anomalyco/blood)
(pre-alpha) compiled to WebAssembly. You can switch between them mid-splash.

![The headline LIQUID, melted and splashing, in the Blood engine](docs/screenshot.png)

## Results

${bullets(notes.headline)}

${results.map((r) => `### Speed in ${r.name}\n\n${asMarkdown(mainTable(r))}\n\n${asMarkdown(extraTable(r))}`).join('\n\n')}

### Particles at 60 FPS

${asMarkdown(capacityTable(results))}

${notes.capacity}

### Size

${asMarkdown(sizeTable(build))}

${notes.size}

${asMarkdown(sharedTable(build))}

### Before and after tuning

${asMarkdown(tuningTable(results, build, before))}

${notes.tuning}

### Startup

${asMarkdown(startupTable(results))}

### Memory

${asMarkdown(memoryTable(results[0]))}

### Do the engines agree?

${bullets(notes.agreement)}

## Caveats

${bullets(notes.caveats)}

## Setup

| | |
|---|---|
${environment.map(([k, v]) => `| ${k} | ${v} |`).join('\n')}

## Reproduce it

\`\`\`sh
${commands}
\`\`\`

\`pnpm serve --host <address>\` serves it to other machines. Over plain HTTP on anything but localhost,
browsers use a coarser clock, so run benchmarks on localhost or over HTTPS.

## How it works

Both engines are position-based fluids in 2D. Each step:

1. Applies gravity, the pull towards the letters and the pointer, then predicts positions.
2. Sorts particles into a uniform grid with a counting sort, and builds neighbour lists from it.
3. Runs ${cfg.solverPasses} passes that nudge particles until the density is even.
4. Works out velocities from the distance moved and smooths them between neighbours.

Lengths are in particle spacings, so the physics means the same at every count: more particles make
finer letters, not bigger ones. The letters are drawn with arithmetic instead of a font, so every
browser starts from the same particles.

| Path | What it holds |
|---|---|
| \`src/engines/js-engine.js\` | The JavaScript engine |
| \`engine/core\`, \`engine/scalar\`, \`engine/simd\` | The Blood engine: shared steps, scalar solver, SIMD solver |
| \`src/engines/blood-engine.js\` | Loader glue for the \`.wasm\` files |
| \`src/shared\` | Headline, scenario, recorded pointer path, renderer, energy and density |
| \`scripts/shrink.mjs\` | Trims the \`.wasm\` files after Blood builds them |
| \`src/bench.js\` | The benchmark behind the button |
| \`results\` | Raw timings from both browsers, tool versions and the summary the page shows |
| \`test\` | Agreement, physics and browser tests |
`);
console.log([...notes.headline, ...notes.agreement].join('\n'));
