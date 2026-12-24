// Energy and density read from an engine's state. Shared, so both are judged the same way.
import { P } from './params.js';

export function measure(engine) {
  const { n, state, params } = engine;
  const g = params[P.GRAVITY], k = params[P.SPRING], floor = params[P.HEIGHT], form = params[P.FORM];
  let kinetic = 0, gravity = 0, spring = 0, density = 0, peak = 0;
  for (let i = 0; i < n; i++) {
    const at = i * 8;
    const y = state[at + 1], vx = state[at + 2], vy = state[at + 3], rho = state[at + 7];
    const hold = Math.min(1, Math.max(0, 2 * form - state[at + 6]));
    const dx = state[at + 4] - state[at], dy = state[at + 5] - y;
    kinetic += 0.5 * (vx * vx + vy * vy);
    gravity += (1 - hold) * g * (floor - y);
    spring += 0.5 * hold * k * (dx * dx + dy * dy);
    density += rho;
    if (rho > peak) peak = rho;
  }
  // Per particle, so runs with different counts can be read side by side.
  return {
    kinetic: kinetic / n, potential: (gravity + spring) / n,
    energy: (kinetic + gravity + spring) / n, density: density / n, peakDensity: peak,
  };
}
