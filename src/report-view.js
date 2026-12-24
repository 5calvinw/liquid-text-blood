// Tables and charts for benchmark results, shared by the page and the README generator.
import { ENGINES } from './engines/index.js';
import { verdict } from './shared/stats.js';

const label = (id) => ENGINES[id].label;
const num = (v) => v.toLocaleString('en');
const ms = (v) => (v < 10 ? v.toFixed(2) : v.toFixed(1));
const mib = (b) => `${(b / 1048576).toFixed(2)} MiB`;
const IDS = Object.keys(ENGINES);
export const isMain = (id) => id === 'js' || id === 'blood';

/** A table as data, so it can become HTML or Markdown. Rows: { cells, group?, aside? }. */
export const asHtml = ({ head, rows, caption }) => `<div class="scroll"><table>${caption ? `<caption>${caption}</caption>` : ''}
<thead><tr>${head.map((h) => `<th scope="col">${h}</th>`).join('')}</tr></thead><tbody>
${rows.map(({ cells, group, aside }) => `<tr class="${group ? 'group ' : ''}${aside ? 'aside' : ''}">${cells
    .map((c, i) => (i ? `<td>${c}</td>` : `<th scope="row">${c}</th>`)).join('')}</tr>`).join('\n')}
</tbody></table></div>`;
export const asMarkdown = ({ head, rows, caption }) => [
  ...(caption ? [caption, ''] : []),
  `| ${head.join(' | ')} |`, `|${head.map((_, i) => (i ? '---:' : '---')).join('|')}|`,
  ...rows.map(({ cells }) => `| ${cells.join(' | ')} |`),
].join('\n');

const row = (result, id, count) => result.perf.find((r) => r.engine === id && r.count === count);

export function compare(result, count, a = 'js', b = 'blood') {
  const { ratio, result: r } = verdict(row(result, a, count).repeatMedians, row(result, b, count).repeatMedians);
  if (r === 'tie') return `Tie (${ratio.toFixed(2)}×)`;
  return r === 'second' ? `${label(b)} ${ratio.toFixed(2)}× faster` : `${label(a)} ${(1 / ratio).toFixed(2)}× faster`;
}

export function mainTable(result) {
  return {
    caption: 'Physics time per step in milliseconds. Lower is better.',
    head: ['Particles', 'JS median', 'JS p95', 'JS p99', 'Blood median', 'Blood p95', 'Blood p99', 'By median'],
    rows: result.config.counts.map((count) => {
      const a = row(result, 'js', count), b = row(result, 'blood', count);
      return { cells: [num(count), ms(a.median), ms(a.p95), ms(a.p99), ms(b.median), ms(b.p95), ms(b.p99), compare(result, count)] };
    }),
  };
}
export function extraTable(result) {
  return {
    caption: 'Not part of the main comparison. Physics time per step in milliseconds.',
    head: ['Particles', 'Engine', 'Median', 'p95', 'p99', 'Against scalar Blood'],
    rows: result.config.counts.flatMap((count) => ['blood-simd', 'js-f64'].map((id, i) => {
      const r = row(result, id, count);
      return { group: !i, cells: [num(count), label(id), ms(r.median), ms(r.p95), ms(r.p99), compare(result, count, id, 'blood')] };
    })),
  };
}
export function capacityTable(results) {
  return {
    caption: 'Most particles whose p95 physics step fits in 16.67 ms, found by running a ladder of counts 4% apart.',
    head: ['Engine', ...results.map((r) => r.name)],
    rows: IDS.map((id) => ({ aside: !isMain(id), cells: [label(id), ...results.map((r) => num(r.capacity[id].count))] })),
  };
}
export function startupTable(results) {
  return {
    caption: `Milliseconds to fetch from localhost, compile and allocate for ${num(results[0].config.startupCount)} particles, plus the first step. Median of ${results[0].config.startups} loads.`,
    head: ['Engine', ...results.flatMap((r) => [`${r.name}: load`, 'first step', 'total'])],
    rows: IDS.map((id) => ({
      aside: !isMain(id),
      cells: [label(id), ...results.flatMap(({ startup }) => [startup[id].load, startup[id].firstStep, startup[id].total].map(ms))],
    })),
  };
}
export function memoryTable(result) {
  return {
    caption: 'Simulation memory. JavaScript: the bytes in its typed arrays. Blood: the whole WebAssembly memory, including its 1 MiB stack. Compiled code is not counted for either.',
    head: ['Particles', 'JavaScript', 'Blood', 'Blood SIMD'],
    rows: result.config.counts.map((count) => ({
      cells: [num(count), ...['js', 'blood', 'blood-simd'].map((id) => mib(row(result, id, count).bytes))],
    })),
  };
}
/** What tuning the solver and the build changed, against the numbers saved from the first version. */
export function tuningTable(results, { sizes }, before) {
  const then = (name, id, count) => before.medians[name].find((p) => p.engine === id && p.count === count)?.median;
  const count = 8000;
  const cell = (a, b, show) => `${show(a)} → ${show(b)} (${(a / b).toFixed(2)}×)`;
  return {
    caption: `First version → now. Speed is the median step at ${num(count)} particles in milliseconds; size is Brotli bytes, loader included.`,
    head: ['Engine', ...results.map((r) => r.name), 'Size'],
    rows: IDS.map((id) => ({ aside: !isMain(id), cells: [label(id),
      ...results.map((r) => cell(then(r.name, id, count), row(r, id, count).median, ms)),
      cell(before.sizes[id].brotli, sizes.engines[id].brotli, num)] })),
  };
}
const sizeRow = (name, s, extra) => ({ ...extra, cells: [name, num(s.raw), num(s.gzip), num(s.brotli)] });
export function sizeTable({ sizes }) {
  return {
    caption: 'Bytes needed to add each engine to a page, minified. Each file is compressed on its own.',
    head: ['Engine', 'Raw', 'gzip -9', 'Brotli 11'],
    rows: [
      sizeRow('JavaScript simulation', sizes.engines.js),
      sizeRow('Blood: scalar .wasm + loader glue', sizes.engines.blood),
      sizeRow('Blood SIMD: SIMD .wasm + loader glue', sizes.engines['blood-simd'], { aside: true }),
      ...Object.entries(sizes.parts).map(([k, s], i) => sizeRow(`Part: ${k}`, s, { aside: true, group: !i })),
    ],
  };
}
export function sharedTable({ sizes }) {
  return {
    caption: 'Shared by every engine, so not counted above.',
    head: ['File', 'Raw', 'gzip -9', 'Brotli 11'],
    rows: Object.entries(sizes.shared).map(([k, s]) => sizeRow(k, s)),
  };
}

function bars(result) {
  const most = Math.max(...result.perf.map((r) => r.median));
  return `<div class="bars" role="img" aria-label="Median physics time per step, also listed in the tables">${result.config.counts.map((count) =>
    `<div class="n">${num(count)} particles</div>${['js', 'js-f64', 'blood', 'blood-simd'].map((id) => {
      const { median } = row(result, id, count);
      return `<div>${label(id)}</div><div class="track"><i class="${id}" style="width:${(median / most * 88).toFixed(2)}%"></i>${ms(median)} ms</div>`;
    }).join('')}`).join('')}</div>`;
}

/** Results of a run in this browser. */
export function resultsView(result) {
  const same = result.agreement.every((a) => a.jsAndBloodIdentical);
  const coarse = result.environment.timerResolutionMs > 0.05;
  return `<h3>Your results</h3>
${asHtml(mainTable(result))}
<p>${same ? 'JavaScript and Blood finished every run with bit-identical particles.' : 'JavaScript and Blood did not finish with identical particles in this browser, so read these times with care.'}</p>
${coarse ? `<p>This browser’s clock moves in steps of ${result.environment.timerResolutionMs.toFixed(2)} ms here, so short steps are rounded. Open the page on localhost or over HTTPS for a finer clock.</p>` : ''}
${bars(result)}${asHtml(extraTable(result))}
${result.capacity ? asHtml(capacityTable([{ ...result, name: 'This browser' }])) : ''}
${asHtml(startupTable([{ ...result, name: 'This browser' }]))}${asHtml(memoryTable(result))}`;
}

const code = (text) => text.replace(/`([^`]+)`/g, '<code>$1</code>');
/** The published runs, from results/summary.json. */
export function publishedView({ results, build, before, notes, environment, commands }) {
  return `${notes.headline.map((t, i) => `<p${i < 3 ? ' class="verdict"' : ''}>${code(t)}</p>`).join('')}
${results.map((r) => `<h3>Speed in ${r.name}</h3>${asHtml(mainTable(r))}${bars(r)}${asHtml(extraTable(r))}`).join('')}
<h3>Particles at 60 FPS</h3>${asHtml(capacityTable(results))}<p>${code(notes.capacity)}</p>
<h3>Size</h3>${asHtml(sizeTable(build))}<p>${code(notes.size)}</p>${asHtml(sharedTable(build))}
<h3>Before and after tuning</h3>${asHtml(tuningTable(results, build, before))}<p>${code(notes.tuning)}</p>
<h3>Startup</h3>${asHtml(startupTable(results))}
<h3>Memory</h3>${asHtml(memoryTable(results[0]))}
<h3>Do the engines agree?</h3><ul>${notes.agreement.map((t) => `<li>${code(t)}</li>`).join('')}</ul>
<h3>Caveats</h3><ul>${notes.caveats.map((t) => `<li>${code(t)}</li>`).join('')}</ul>
<h3>Setup</h3><dl class="env">${environment.map(([k, v]) => `<dt>${k}</dt><dd>${code(v)}</dd>`).join('')}</dl>
<h3>Reproduce it</h3><pre><code>${commands}</code></pre>`;
}
