// Loader glue for the Blood engine. It allocates the buffers inside WebAssembly memory
// with Blood's own allocator, then exposes the same interface as js-engine.js.
export async function createEngine({ n, cols, cells, slots, params: paramCount }, url) {
  const source = await WebAssembly.instantiateStreaming(fetch(url));
  return wrap(source.instance.exports, n, cols, cells, slots, paramCount);
}

// Floats per record for the first slices: params, state, pos, old, move.
const WIDTH = [1, 8, 2, 2, 2];

export function wrap(wasm, n, cols, cells, slots, paramCount) {
  wasm.__wasm_call_ctors();
  // Lengths in the order lt_step takes its slices; all elements are 4 bytes wide.
  const lengths = [paramCount, 8 * n, 2 * n, 2 * n, 2 * n, n, n, n, n, cells + 2, n + 1, slots];
  const total = lengths.reduce((a, b) => a + b, 0) * 4;
  const base = wasm.blood_alloc(total, 16) >>> 0;
  if (!base) throw new Error('Out of WebAssembly memory');
  new Uint8Array(wasm.memory.buffer, base, total).fill(0);
  const args = [cols];
  const views = [];
  let at = base;
  for (const len of lengths) {
    // Blood counts whole records: 8 floats per particle, 2 per point.
    args.push(at, len / (WIDTH[views.length] ?? 1));
    views.push(new Float32Array(wasm.memory.buffer, at, len));
    at += len * 4;
  }
  const [params, state] = views;
  return {
    n, params, state,
    /** Advance one timestep; returns how many neighbour pairs were found. */
    step: wasm.lt_step.bind(null, ...args),
    bytes: wasm.memory.buffer.byteLength,
  };
}
