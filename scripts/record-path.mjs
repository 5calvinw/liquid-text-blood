// Records src/shared/pointer-path.json from the live page: real pointer events, one sample
// per physics step. The mouse is moved by this script, not by hand.
//   node scripts/record-path.mjs   (then rebuild)
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { serve } from './serve.mjs';
import { TIMELINE } from '../src/shared/scene.js';

const { server, url } = await serve({ root: fileURLToPath(new URL('../dist', import.meta.url)) });
const browser = await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const page = await browser.newPage({ viewport: { width: 1000, height: 760 } });
await page.goto(url);
// The fewest particles, so the software-drawn page keeps up with 60 steps a second.
await page.evaluate(() => { const c = document.getElementById('count'); c.value = 0; c.dispatchEvent(new Event('input')); });
await page.waitForTimeout(500);
const box = await page.locator('#stage').boundingBox();
const at = (u, v) => page.mouse.move(box.x + u * box.width, box.y + v * box.height);
const steps = () => page.evaluate(() => window.rec.length);
await page.evaluate((limit) => { window.rec = window.liquid.live.record(limit); }, TIMELINE.end);

const dragFrom = TIMELINE.melt + TIMELINE.meltFor, dragTo = TIMELINE.reform - 10;
while (await steps() < dragFrom) await page.waitForTimeout(4);
await at(0.12, 0.45);
await page.mouse.down();
for (let s; (s = await steps()) < dragTo;) {
  const t = (s - dragFrom) / (dragTo - dragFrom);
  // Two fast sweeps through the goo, dipping into the pool and flicking up at each end.
  await at(0.5 - 0.4 * Math.cos(t * Math.PI * 4), 0.72 + 0.2 * Math.sin(t * Math.PI * 9));
}
await page.mouse.up();
while (await steps() < TIMELINE.end) await page.waitForTimeout(10);
const samples = await page.evaluate(() => [...window.rec]);
writeFileSync(new URL('../src/shared/pointer-path.json', import.meta.url),
  `[\n${samples.map((s) => JSON.stringify(s)).join(',\n')}\n]\n`);
console.log(`${samples.length} samples, ${samples.filter(Boolean).length} with the pointer down`);
await browser.close();
server.close();
