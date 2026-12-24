// Layout of the Float32Array both engines read their settings from. Lengths are in
// "rest spacings": 1 unit is the distance between neighbouring particles at rest,
// so every constant below means the same thing at every particle count.
export const P = {
  DT: 0, WIDTH: 1, HEIGHT: 2, H: 3, GRAVITY: 4, FORM: 5, SPRING: 6, DAMP: 7, VMAX: 8,
  PTR_X: 9, PTR_Y: 10, PTR_VX: 11, PTR_VY: 12, PTR_R: 13, PTR_PULL: 14,
  RHO0: 15, GRAD: 16, COHESION: 17, RELAX: 18, VISCOSITY: 19,
};
export const PARAM_COUNT = 20;

export const DT = 1 / 60;
export const H = 2.2;
export const ITERATIONS = 4;
/** Neighbour-list slots per particle, on average. The tests check it is never filled. */
export const NEIGHBOR_SLOTS = 32;
export const DEFAULT_SEED = 0x1b100d;

/** Sum of the poly6 kernel over a hexagonal lattice with spacing 1: density at rest. */
export function restDensity(h) {
  let sum = 0;
  const reach = Math.ceil(h) + 1;
  for (let row = -reach * 2; row <= reach * 2; row++) {
    for (let col = -reach * 2; col <= reach * 2; col++) {
      const x = col + (row & 1 ? 0.5 : 0);
      const y = row * Math.sqrt(3) / 2;
      const w = h * h - (x * x + y * y);
      if (w > 0) sum += w * w * w;
    }
  }
  return sum;
}

/** Constraint relaxation: firm for liquid, soft while particles thread past each other to re-form. */
export const FIRM = 0.35, SOFT = 40;

export function writeDefaults(p, width, height) {
  const rho0 = restDensity(H);
  p[P.DT] = DT;
  p[P.WIDTH] = width;
  p[P.HEIGHT] = height;
  p[P.H] = H;
  p[P.GRAVITY] = 0.42 * height;
  p[P.FORM] = 1;
  p[P.SPRING] = 60;
  p[P.DAMP] = 11;
  p[P.VMAX] = 0.75 * H / DT;
  p[P.PTR_R] = 0.11 * height;
  p[P.RHO0] = rho0;
  // The kernel is (h² - r²)³, so its gradient is -6 (h² - r²)² times the offset. No square root.
  p[P.GRAD] = 6 / rho0;
  p[P.COHESION] = 0.06;
  p[P.RELAX] = FIRM;
  p[P.VISCOSITY] = 0.12;
}
