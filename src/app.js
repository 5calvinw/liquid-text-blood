import { createLive } from './live.js';
import { runBenchmark } from './bench.js';
import { resultsView, publishedView } from './report-view.js';

const $ = (id) => document.getElementById(id);
const COUNTS = [500, 1000, 2000, 3000, 4000, 6000, 8000, 12000, 16000, 24000, 32000, 50000, 75000, 100000];
const number = (v) => v.toLocaleString('en');

const live = createLive($('stage'), (s) => {
  $('s-ms').textContent = `${s.ms.toFixed(2)} ms`;
  $('s-budget').textContent = `${Math.round(s.ms / (1000 / 60) * 100)}%`;
  $('s-fps').textContent = Math.round(s.fps);
  $('s-pairs').textContent = s.pairs.toFixed(1);
  $('s-density').textContent = `${s.density.toFixed(2)}×`;
  $('melt').textContent = s.melted ? 'Re-form' : 'Melt';
});

function notify(text) {
  $('notice').textContent = text;
  $('notice').hidden = !text;
}
async function choose() {
  const id = document.querySelector('input[name="engine"]:checked').value;
  const count = COUNTS[$('count').value];
  try {
    await live.use(id, count);
    document.body.dataset.look = id === 'js' ? 'js' : 'blood';
    notify(live.supported ? '' : 'This browser has no WebGL2, so the liquid can’t be drawn. The benchmark still works.');
  } catch (error) {
    notify(`That engine couldn’t start: ${error.message}`);
  }
}
for (const input of document.querySelectorAll('input[name="engine"]')) input.addEventListener('change', choose);
// Label at once, but load only when the slider rests: big counts take a moment to lay out.
let resting = 0;
$('count').addEventListener('input', () => {
  $('count-out').textContent = number(COUNTS[$('count').value]);
  clearTimeout(resting);
  resting = setTimeout(choose, 150);
});
$('melt').addEventListener('click', () => { $('melt').textContent = live.toggle() ? 'Re-form' : 'Melt'; });

let result = null;
$('bench').addEventListener('click', async () => {
  const controls = [$('bench'), $('preset'), $('export'), $('count'), $('melt'),
    ...document.querySelectorAll('input[name="engine"]')];
  for (const c of controls) c.disabled = true;
  live.pause();
  const [bar, label] = $('progress').children;
  $('progress').hidden = false;
  $('own-results').replaceChildren();
  try {
    result = await runBenchmark({
      preset: $('preset').value,
      onProgress(done, text) { bar.value = done; if (text) label.textContent = text; },
    });
    $('own-results').innerHTML = resultsView(result);
    window.liquid.result = result;
  } catch (error) {
    window.liquid.error = String(error?.stack ?? error);
    $('own-results').textContent = `The benchmark stopped: ${error.message}`;
  }
  $('progress').hidden = true;
  for (const c of controls) c.disabled = false;
  $('export').disabled = !result;
  live.resume();
});
$('export').addEventListener('click', () => {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(result, null, 1)], { type: 'application/json' }));
  link.download = `liquid-typography-${result.date.slice(0, 19).replaceAll(':', '')}.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
});

// Used by the tests and by scripts/record-path.mjs.
window.liquid = { live, result: null, error: null };

await choose();
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) setTimeout(() => live.demo(), 900);

const summary = await fetch('./summary.json').then((r) => (r.ok ? r.json() : null)).catch(() => null);
if (summary) $('published-body').innerHTML = publishedView(summary);
