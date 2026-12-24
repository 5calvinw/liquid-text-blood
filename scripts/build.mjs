// Builds dist/: two Blood WebAssembly modules (compiled, then shrunk), the minified engines and the page.
// Also records sizes, tool versions and flags in dist/build-info.json.
import { execFileSync } from 'node:child_process';
import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { cpus, homedir, release } from 'node:os';
import { delimiter, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { brotliCompressSync, constants, gzipSync } from 'node:zlib';
import * as esbuild from 'esbuild';
import { shrink } from './shrink.mjs';

const root = fileURLToPath(new URL('..', import.meta.url));
const dist = join(root, 'dist');
const src = (p) => join(root, 'src', p);

// Tools are looked up on PATH first, then where the README installs them.
const env = {
  ...process.env,
  PATH: [process.env.PATH, join(homedir(), '.blood/bin'),
    join(homedir(), '.local/opt/llvm-21/usr/lib/llvm-21/bin')].join(delimiter),
};
const run = (cmd, args, extra = {}) =>
  execFileSync(cmd, args, { encoding: 'utf8', env: { ...env, ...extra }, cwd: join(root, 'engine') }).trim();

const WASM_FLAGS = ['--emit', 'cdylib', '--target', 'wasm32-unknown-unknown', '--opt', '2'];
export const MODULES = [
  { file: 'liquid-scalar.wasm', entry: 'liquid.scalar.root', env: { BLOOD_CPU: '-mno-simd128' }, simd: false },
  { file: 'liquid-simd.wasm', entry: 'liquid.simd.root', env: {}, simd: true },
];

rmSync(dist, { recursive: true, force: true });
mkdirSync(dist, { recursive: true });
const linked = {}; // module sizes as Blood leaves them, before shrink.mjs
for (const m of MODULES) {
  const file = join(dist, m.file);
  run('blood', ['build', m.entry, ...WASM_FLAGS, '-o', file], m.env);
  const before = readFileSync(file);
  linked[m.file] = before.length;
  writeFileSync(file, shrink(before, { simd: m.simd }).bytes);
}

const minify = { bundle: true, minify: true, format: 'esm', target: 'es2022', legalComments: 'none' };
const jsSource = readFileSync(src('engines/js-engine.js'), 'utf8');
// The unrounded variant is the same file with every `f(...)` call reduced to its argument.
const f64Source = jsSource.replace('const f = Math.fround;\n', '').replace(/\bf\(/g, '(');
await Promise.all([
  esbuild.build({ ...minify, entryPoints: [src('engines/js-engine.js')], outfile: join(dist, 'engine-js.js') }),
  esbuild.build({ ...minify, entryPoints: [src('engines/blood-engine.js')], outfile: join(dist, 'engine-blood.js') }),
  esbuild.build({ ...minify, stdin: { contents: f64Source }, outfile: join(dist, 'engine-js-f64.js') }),
  esbuild.build({ ...minify, entryPoints: [src('app.js')], outfile: join(dist, 'app.js') }),
  esbuild.build({
    ...minify, entryPoints: [src('style.css')], outfile: join(dist, 'style.css'),
    loader: { '.woff2': 'file' }, assetNames: '[name]',
  }),
]);
cpSync(src('index.html'), join(dist, 'index.html'));
if (existsSync(join(root, 'results/summary.json'))) cpSync(join(root, 'results/summary.json'), join(dist, 'summary.json'));

const measure = (...files) => {
  const parts = files.map((path) => readFileSync(path));
  const sum = (fn) => parts.reduce((total, part) => total + fn(part), 0);
  return {
    raw: sum((b) => b.length),
    gzip: sum((b) => gzipSync(b, { level: 9 }).length),
    brotli: sum((b) => brotliCompressSync(b, {
      params: { [constants.BROTLI_PARAM_QUALITY]: 11, [constants.BROTLI_PARAM_SIZE_HINT]: b.length },
    }).length),
  };
};
const out = (name) => join(dist, name);
const font = readFileSync(out('style.css'), 'utf8').match(/[\w-]+\.woff2/)[0];
const sizes = {
  engines: {
    js: measure(out('engine-js.js')),
    blood: measure(out('liquid-scalar.wasm'), out('engine-blood.js')),
    'blood-simd': measure(out('liquid-simd.wasm'), out('engine-blood.js')),
    'js-f64': measure(out('engine-js-f64.js')),
  },
  parts: {
    'liquid-scalar.wasm': measure(out('liquid-scalar.wasm')),
    'liquid-simd.wasm': measure(out('liquid-simd.wasm')),
    'engine-blood.js (loader glue)': measure(out('engine-blood.js')),
    'js-engine.js, before minifying': measure(src('engines/js-engine.js')),
  },
  shared: {
    'app.js (renderer, scene, benchmark, page)': measure(out('app.js')),
    'style.css': measure(out('style.css')),
    'index.html': measure(out('index.html')),
    [`${font} (font)`]: measure(out(font)),
  },
};
const os = existsSync('/etc/os-release')
  ? readFileSync('/etc/os-release', 'utf8').match(/PRETTY_NAME="(.*)"/)[1] : process.platform;
const info = {
  built: new Date().toISOString(),
  blood: run('blood', ['--version']),
  clang: run('clang', ['--version']).split('\n')[0],
  wasmLd: run('wasm-ld', ['--version']),
  binaryen: JSON.parse(readFileSync(join(root, 'node_modules/binaryen/package.json'), 'utf8')).version,
  esbuild: esbuild.version, node: process.version,
  flags: Object.fromEntries(MODULES.map((m) => [m.file,
    [...Object.entries(m.env).map(([k, v]) => `${k}=${v}`), 'blood build', m.entry, ...WASM_FLAGS].join(' ')])),
  machine: { cpu: cpus()[0].model.trim(), cores: cpus().length, os, kernel: release() },
  linked, sizes,
};
writeFileSync(out('build-info.json'), JSON.stringify(info, null, 2) + '\n');
for (const [id, s] of Object.entries(sizes.engines)) {
  console.log(`${id.padEnd(11)} raw ${s.raw}  gzip ${s.gzip}  brotli ${s.brotli}`);
}
