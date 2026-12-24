// Runs the page's own benchmark by pressing its button, in each browser in turn, and saves
// what its Export JSON button would. Browsers never run at the same time.
//   pnpm bench [--browser chrome|firefox] [--preset full|quick]
import { mkdirSync, writeFileSync } from 'node:fs';
import { loadavg } from 'node:os';
import { fileURLToPath } from 'node:url';
import { chromium, firefox } from 'playwright';
import { serve } from './serve.mjs';

const flag = (name, fallback) => {
  const at = process.argv.indexOf(name);
  return at > 0 ? process.argv[at + 1] : fallback;
};
const only = flag('--browser', ''), preset = flag('--preset', 'full');
const { server, url } = await serve({ root: fileURLToPath(new URL('../dist', import.meta.url)) });
const out = new URL('../results/', import.meta.url);
mkdirSync(out, { recursive: true });

for (const [id, name, type] of [['chrome', 'Chrome', chromium], ['firefox', 'Firefox', firefox]]) {
  if (only && only !== id) continue;
  const loadBefore = loadavg()[0];
  const browser = await type.launch();
  const page = await browser.newPage({ reducedMotion: 'reduce' });
  await page.goto(url);
  await page.selectOption('#preset', preset);
  await page.click('#bench');
  let shown = '';
  for (;;) {
    const state = await page.evaluate(() => ({
      done: !!window.liquid.result, error: window.liquid.error,
      text: `${Math.round(document.querySelector('progress').value * 100)}% ${document.querySelector('#progress span').textContent}`,
    }));
    if (state.error) throw new Error(state.error);
    if (state.done) break;
    if (state.text !== shown) console.log(`${name}: ${shown = state.text}`);
    await page.waitForTimeout(3000);
  }
  const result = await page.evaluate(() => window.liquid.result);
  const saved = { name, browserVersion: browser.version(), headless: true, loadBefore, ...result };
  writeFileSync(new URL(`${id}.json`, out), JSON.stringify(saved) + '\n');
  console.log(`${name} ${browser.version()}: done in ${result.seconds.toFixed(0)}s, saved results/${id}.json`);
  await browser.close();
}
server.close();
