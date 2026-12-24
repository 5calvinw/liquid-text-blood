// Live mode: fixed-step physics, pointer input, and the melt / re-form cycle.
import { loadEngine } from './engines/index.js';
import { plan, seedEngine, setForm, setPointer } from './shared/scene.js';
import { P, DT, ITERATIONS } from './shared/params.js';
import { createRenderer } from './shared/renderer.js';

const REFORM_AFTER = 2.6;     // seconds without touching before the letters come back
const SAMPLES = 90;
const FRAME_MS = 1000 / 60;

export function createLive(canvas, onStats) {
  const renderer = createRenderer(canvas);
  const pointer = { down: false, u: 0, v: 0, du: 0, dv: 0, nextU: 0, nextV: 0 };
  const times = new Float64Array(SAMPLES);
  let engine = null, id = null, count = 0, loading = 0;
  let running = true, melted = false, idle = 0, held = false;
  let softness = 0;
  let last = 0, owed = 0, taken = 0, pairs = 0, frames = 0, shown = 0;
  let recording = null;
  let layout = null, stepMs = 0;

  async function use(nextId, nextCount) {
    const ticket = ++loading;
    // Laying out many particles takes a while, so switching engines reuses the last layout.
    if (layout?.n !== nextCount) layout = plan(nextCount);
    const wanted = layout;
    const next = await loadEngine(nextId, wanted);
    if (ticket !== loading) return;
    seedEngine(next, wanted);
    // Switching engine at the same count carries the goo over mid-splash.
    if (engine && nextCount === count) {
      next.state.set(engine.state);
      next.params.set(engine.params);
    }
    engine = next; id = nextId; count = nextCount; taken = 0; stepMs = 0;
  }

  function place(event) {
    const box = canvas.getBoundingClientRect();
    pointer.nextU = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    pointer.nextV = Math.min(1, Math.max(0, (event.clientY - box.top) / box.height));
  }
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    place(event);
    Object.assign(pointer, { down: true, u: pointer.nextU, v: pointer.nextV, du: 0, dv: 0 });
    canvas.classList.add('held');
    melted = true;
  });
  canvas.addEventListener('pointermove', (event) => { if (pointer.down) place(event); });
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    canvas.addEventListener(type, () => { pointer.down = false; idle = 0; canvas.classList.remove('held'); });
  }

  function step() {
    const aspect = engine.params[P.WIDTH] / engine.params[P.HEIGHT];
    pointer.du = pointer.du * 0.5 + 0.5 * (pointer.nextU - pointer.u) * aspect / DT;
    pointer.dv = pointer.dv * 0.5 + 0.5 * (pointer.nextV - pointer.v) / DT;
    pointer.u = pointer.nextU;
    pointer.v = pointer.nextV;
    setPointer(engine, pointer.down, pointer.u, pointer.v, pointer.du, pointer.dv);
    if (recording && recording.length < recording.limit) {
      recording.push(pointer.down
        ? [1, ...[pointer.u, pointer.v, pointer.du, pointer.dv].map((v) => +v.toFixed(4))] : 0);
    }
    if (melted && !pointer.down && !held && (idle += DT) > REFORM_AFTER) melted = false;
    const form = engine.params[P.FORM];
    const next = melted ? Math.max(0, form - DT / 0.8) : Math.min(1, form + DT / 0.8);
    // Soft from the moment the letters start pulling until shortly after they are whole.
    if (melted) softness = 0;
    else softness = next < 1 ? 1 : Math.max(0, softness - DT / 0.8);
    setForm(engine, next, softness);
    const from = performance.now();
    pairs = engine.step(ITERATIONS);
    stepMs = performance.now() - from;
    times[taken++ % SAMPLES] = stepMs;
  }

  function frame(now) {
    requestAnimationFrame(frame);
    if (!running || !engine) { last = now; return; }
    // Too many particles for real time: one step per frame, so the liquid slows down
    // but the page doesn't stall trying to catch up.
    owed = Math.min(owed + (now - last) / 1000, (stepMs > FRAME_MS / 2 ? 1 : 2.5) * DT);
    last = now;
    for (; owed >= DT; owed -= DT) step();
    renderer?.draw(engine, engine.params[P.WIDTH], engine.params[P.HEIGHT], id.startsWith('js') ? 'js' : 'blood');
    frames++;
    if (now - shown > 400 && taken) {
      const recent = Array.from(times.subarray(0, Math.min(taken, SAMPLES))).sort((a, b) => a - b);
      let density = 0;
      for (let i = 0; i < count; i++) density += engine.state[i * 8 + 7];
      onStats({
        ms: recent[recent.length >> 1], fps: frames * 1000 / (now - shown),
        pairs: pairs / count, density: density / count, melted,
      });
      frames = 0;
      shown = now;
    }
  }
  requestAnimationFrame(frame);

  return {
    use,
    supported: !!renderer,
    /** Melt and stay melted, or let the letters come back. */
    toggle() {
      melted = held = !melted;
      idle = 0;
      return melted;
    },
    /** Melt once, then re-form by itself. */
    demo() { melted = true; idle = 1; },
    pause() { running = false; },
    resume() { running = true; },
    /** Keep the next `limit` pointer samples, one per physics step. */
    record(limit) { recording = Object.assign([], { limit }); return recording; },
    snapshot: () => ({ id, count, form: engine?.params[P.FORM], state: engine && Array.from(engine.state) }),
  };
}
