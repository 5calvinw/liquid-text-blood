// Loader glue for the Blood engine. It adds fresh pages to WebAssembly memory for the
// buffers, then exposes the same interface as js-engine.js.
export async function createEngine(plan, url) {
  const source = await WebAssembly.instantiateStreaming(fetch(url));
  return wrap(source.instance.exports, plan);
}

export function wrap({ memory, lt_step }, { n, cols, cells, slots, params: paramCount }) {
  // [records, 4-byte values per record] in the order lt_step takes its slices. `pos`,
  // `scratch` and `lam` have four spare records, which the SIMD build uses as padding.
  const slices = [
    [1, paramCount], [n, 8], [n + 4, 2], [n + 4, 2], [n + 4, 1],
    [n, 1], [cells + 2, 1], [n + 1, 1], [slots, 1], [slots, 1], [slots, 1],
  ];
  const total = slices.reduce((sum, [records, width]) => sum + records * width, 0) * 4;
  // New pages arrive zeroed, and no other code uses them.
  let at = memory.grow(Math.ceil(total / 65536)) * 65536;
  const args = [cols];
  const [params, state] = slices.map(([records, width]) => {
    const view = new Float32Array(memory.buffer, at, records * width);
    args.push(at, records);
    at += view.byteLength;
    return view;
  });
  return {
    n, params, state,
    /** Advance one timestep; returns how many neighbour pairs were found. */
    step: lt_step.bind(null, ...args),
    bytes: memory.buffer.byteLength,
  };
}
