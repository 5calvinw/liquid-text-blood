// Drives the built page in real browsers. BROWSER=chrome or BROWSER=firefox picks one.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import test, { after, before } from 'node:test';
import { chromium, firefox } from 'playwright';
import { serve } from '../scripts/serve.mjs';

const name = process.env.BROWSER ?? 'chrome';
let site, browser, page;
const problems = [];
const root = fileURLToPath(new URL('../dist', import.meta.url));

before(async () => {
  site = await serve({ root });
  browser = name === 'firefox'
    // Headless Firefox has no WebGL2 here; in a window (a virtual one will do) it draws in software.
    ? await firefox.launch({ headless: !process.env.HEADED, firefoxUserPrefs: { 'webgl.force-enabled': true } })
    : await chromium.launch({ args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  page = await browser.newPage({ viewport: { width: 640, height: 720 }, reducedMotion: 'reduce', acceptDownloads: true });
  page.on('pageerror', (e) => problems.push(String(e)));
  await page.goto(site.url);
  // Software rendering is slow, so keep the live test small.
  await page.evaluate(() => { const c = document.getElementById('count'); c.value = 0; c.dispatchEvent(new Event('input')); });
  await page.waitForFunction(() => window.liquid.live.snapshot().count === 500);
});
after(async () => { await browser?.close(); site?.server.close(); });

const miss = () => page.evaluate(() => {
  const { state, count } = window.liquid.live.snapshot();
  let sum = 0;
  for (let i = 0; i < count; i++) sum += Math.hypot(state[8 * i] - state[8 * i + 4], state[8 * i + 1] - state[8 * i + 5]);
  return sum / count;
});

test(`${name}: the renderer starts`, { skip: name === 'firefox' && !process.env.HEADED && 'needs xvfb-run' }, async () => {
  assert.equal(await page.evaluate(() => window.liquid.live.supported), true);
});

test(`${name}: dragging splashes the headline, then it re-forms`, async () => {
  assert.ok(await miss() < 0.8, 'starts as letters');
  const box = await page.locator('#stage').boundingBox();
  const at = (u, v) => page.mouse.move(box.x + u * box.width, box.y + v * box.height);
  await at(0.2, 0.4);
  await page.mouse.down();
  for (let i = 0; i < 20; i++) { await at(0.2 + 0.03 * i, 0.4 + 0.02 * (i % 5)); await page.waitForTimeout(20); }
  await page.waitForTimeout(500);
  await page.mouse.up();
  const splashed = await miss();
  assert.ok(splashed > 1.5, `goo moved (${splashed})`);
  const deadline = Date.now() + 25000;
  while (await miss() > 1 && Date.now() < deadline) await page.waitForTimeout(250);
  assert.ok(await miss() <= 1, 'letters came back');
});

test(`${name}: every engine can be switched to, and stats update`, async () => {
  for (const id of ['js', 'blood-simd', 'blood']) {
    await page.locator(`input[value="${id}"]`).check({ force: true });
    await page.waitForFunction((want) => window.liquid.live.snapshot().id === want, id);
    await page.waitForFunction(() => /^\d+\.\d\d ms$/.test(document.getElementById('s-ms').textContent));
  }
});

test(`${name}: the slider reaches 100,000 particles and they move`, async () => {
  const slide = (to) => page.evaluate((v) => {
    const c = document.getElementById('count');
    c.value = v === 'max' ? c.max : v;
    c.dispatchEvent(new Event('input'));
  }, to);
  await page.locator('input[value="blood-simd"]').check({ force: true });
  await slide('max');
  await page.waitForFunction(() => window.liquid.live.snapshot().count === 100000, null, { polling: 500 });
  const reading = () => page.evaluate(() => {
    const { state } = window.liquid.live.snapshot();
    return { finite: state.every(Number.isFinite), y: state[1] };
  });
  await page.click('#melt');
  const before = await reading();
  await page.waitForFunction((y) => Math.abs(window.liquid.live.snapshot().state[1] - y) > 1, before.y, { polling: 500 });
  assert.ok((await reading()).finite);
  await page.click('#melt');
  await slide(0);
  await page.waitForFunction(() => window.liquid.live.snapshot().count === 500);
});

test(`${name}: the quick benchmark runs, agrees and exports JSON`, async () => {
  await page.selectOption('#preset', 'quick');
  await page.click('#bench');
  await page.waitForFunction(() => window.liquid.result || window.liquid.error, null, { timeout: 110000 });
  assert.equal(await page.evaluate(() => window.liquid.error), null);
  const [download] = await Promise.all([page.waitForEvent('download'), page.click('#export')]);
  const result = JSON.parse(readFileSync(await download.path(), 'utf8'));
  assert.equal(result.environment.crossOriginIsolated, true);
  assert.ok(result.agreement.every((a) => a.jsAndBloodIdentical), 'JS and Blood end bit-identical');
  assert.equal(result.perf.length, 8);
  for (const r of result.perf) assert.ok(r.median > 0 && r.median <= r.p95 && r.p95 <= r.p99);
  assert.ok(await page.locator('#own-results table').count() >= 3);
  assert.deepEqual(problems, []);
});
