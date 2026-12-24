// The engines the page can run. Files are loaded on demand from the build output.
export const ENGINES = {
  js: { label: 'JavaScript', detail: 'plain JS, every operation rounded to f32', module: './engine-js.js' },
  blood: { label: 'Blood', detail: 'WebAssembly, scalar', module: './engine-blood.js', wasm: './liquid-scalar.wasm' },
  'blood-simd': { label: 'Blood SIMD', detail: 'WebAssembly, SIMD128', module: './engine-blood.js', wasm: './liquid-simd.wasm' },
  'js-f64': { label: 'JavaScript, no rounding', detail: 'same code without Math.fround', module: './engine-js-f64.js' },
};

/** Load an engine and allocate it. `bust` forces a fresh download and compile, for timing startup. */
export async function loadEngine(id, plan, bust = '') {
  const { module, wasm } = ENGINES[id];
  const { createEngine } = await import(new URL(module + bust, import.meta.url).href);
  return createEngine(plan, wasm && new URL(wasm + bust, import.meta.url).href);
}
