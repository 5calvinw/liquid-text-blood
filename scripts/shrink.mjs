// Post-link step for the Blood modules, using Binaryen. It changes no arithmetic and removes
// no check:
//  - only `memory` and `lt_step` stay exported, so the unused allocator and runtime drop out;
//  - functions that never return are Blood's trap reporters. They note where a check failed,
//    then stop the program. Here they just stop it: same traps, without the diagnostics.
import binaryen from 'binaryen';

const F = binaryen.Features;
const FEATURES = F.MutableGlobals | F.SignExt | F.NontrappingFPToInt | F.BulkMemory | F.BulkMemoryOpt;
const KEEP = new Set(['memory', 'lt_step']);

export function shrink(bytes, { simd = false, optimize = 3, shrinkLevel = 0 } = {}) {
  const module = binaryen.readBinary(bytes);
  module.setFeatures(simd ? FEATURES | F.SIMD128 : FEATURES);
  for (let i = module.getNumExports() - 1; i >= 0; i--) {
    const { name } = binaryen.getExportInfo(module.getExportByIndex(i));
    if (!KEEP.has(name)) module.removeExport(name);
  }
  let reporters = 0;
  for (let i = 0; i < module.getNumFunctions(); i++) {
    const ref = module.getFunctionByIndex(i);
    const { body, results } = binaryen.getFunctionInfo(ref);
    if (results !== binaryen.none || binaryen.getExpressionType(body) !== binaryen.unreachable) continue;
    binaryen.Function.setBody(ref, module.unreachable());
    reporters++;
  }
  binaryen.setOptimizeLevel(optimize);
  binaryen.setShrinkLevel(shrinkLevel);
  module.optimize();
  module.optimize();
  if (!module.validate()) throw new Error('Binaryen produced an invalid module');
  const out = module.emitBinary();
  module.dispose();
  return { bytes: out, reporters };
}
