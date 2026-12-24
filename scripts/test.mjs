// Builds, then runs every check. Independent suites run side by side: none of them
// assert on timing, so sharing the CPU cannot change a result.
import { spawn, spawnSync } from 'node:child_process';
import { homedir } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const PATH = [process.env.PATH, join(homedir(), '.blood/bin'),
  join(homedir(), '.local/opt/llvm-21/usr/lib/llvm-21/bin')].join(delimiter);
function run(title, cmd, args, { cwd = root, env = {} } = {}) {
  const from = Date.now();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(cmd, args, { cwd, env: { ...process.env, PATH, ...env } });
    child.stdout.on('data', (d) => { output += d; });
    child.stderr.on('data', (d) => { output += d; });
    child.on('error', (e) => { output += e; });
    child.on('close', (code) => {
      console.log(`${code ? 'FAIL' : 'ok  '} ${title} (${((Date.now() - from) / 1000).toFixed(1)}s)`);
      console.log(output.trim().replace(/^/gm, '     '));
      resolve(code === 0);
    });
  });
}
const engine = join(root, 'engine');
const xvfb = spawnSync('which', ['xvfb-run']).status === 0;
const spec = ['--test', '--test-reporter=spec'];
let ok = await run('build', 'node', ['scripts/build.mjs']);
if (ok) {
  const blood = async () => await run('blood check', 'blood', ['check'], { cwd: engine })
    && await run('blood lint', 'blood', ['lint'], { cwd: engine })
    && run('blood test', 'blood', ['test'], { cwd: engine });
  const results = await Promise.all([
    blood(),
    run('engines and shared code', 'node', ['--expose-gc', ...spec, 'test/shared.test.mjs', 'test/engines.test.mjs', 'test/long-run.test.mjs']),
    run('page in Chrome', 'node', [...spec, 'test/page.test.mjs'], { env: { BROWSER: 'chrome' } }),
    xvfb
      ? run('page in Firefox', 'xvfb-run', ['-a', 'node', ...spec, 'test/page.test.mjs'], { env: { BROWSER: 'firefox', HEADED: '1' } })
      : run('page in Firefox (headless)', 'node', [...spec, 'test/page.test.mjs'], { env: { BROWSER: 'firefox' } }),
  ]);
  ok = results.every(Boolean);
}
console.log(ok ? '\nAll checks passed.' : '\nSome checks failed.');
process.exit(ok ? 0 : 1);
