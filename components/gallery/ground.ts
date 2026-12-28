/**
 * The lattice's height at one point, as `HEIGHT` in world-paint.ts works it
 * out on the graphics card: for walking on it, not flying through it, and
 * floating works on it. Change both together. (Without the pointer's swirl.)
 */

import type { Settings } from "./world-settings";

const fract = (v: number) => v - Math.floor(v);
const mod289 = (v: number) => v - Math.floor(v / 289) * 289;
const permute = (v: number) => mod289((v * 34 + 1) * v);

/** Ashima's 2D simplex noise, line by line. */
export function snoise(vx: number, vy: number): number {
  const C = 0.211324865405187, F = 0.366025403784439;
  const s = (vx + vy) * F;
  const ix = Math.floor(vx + s), iy = Math.floor(vy + s);
  const g = (ix + iy) * C;
  const x0 = vx - ix + g, y0 = vy - iy + g;
  const right = x0 > y0;
  const i1x = right ? 1 : 0, i1y = right ? 0 : 1;
  const x1 = x0 + C - i1x, y1 = y0 + C - i1y;
  const x2 = x0 - 0.577350269189626, y2 = y0 - 0.577350269189626;
  const mx = mod289(ix), my = mod289(iy);
  const corner = (x: number, y: number, dx: number, dy: number) => {
    const p = permute(permute(my + dy) + mx + dx);
    let m = Math.max(0.5 - (x * x + y * y), 0);
    m *= m; m *= m;
    const q = 2 * fract(p * 0.024390243902439) - 1;
    const h = Math.abs(q) - 0.5;
    const a = q - Math.floor(q + 0.5);
    return m * (1.79284291400159 - 0.85373472095314 * (a * a + h * h)) * (a * x + h * y);
  };
  return 130 * (corner(x0, y0, 0, 0) + corner(x1, y1, i1x, i1y) + corner(x2, y2, 1, 1));
}

export interface Moment {
  time: number;
  clock: number;
  /** x, z, start, strength: four numbers each. */
  ripples: Float32Array;
  /** x, z, presence. */
  pointer: readonly [number, number, number];
  globe: { c: readonly [number, number, number]; r: number };
}

export function groundAt(x: number, z: number, p: Settings, m: Moment): number {
  const t = m.time;
  let ripple = 0;
  for (let i = 0; i < m.ripples.length; i += 4) {
    const age = m.clock - m.ripples[i + 2]!, power = m.ripples[i + 3]!;
    if (power <= 0 || age < 0) continue;
    const wave = Math.max(p.rippleWave, 0.1);
    const d = Math.hypot(x - m.ripples[i]!, z - m.ripples[i + 1]!) - age * p.rippleSpeed;
    ripple += power * Math.sin((d * 6.2831853) / wave) * Math.exp((-d * d) / (wave * wave * 2)) * Math.exp(-age * p.rippleDecay);
  }

  let u = x + p.flowX * t, v = z + p.flowZ * t;
  const wu = snoise(u * p.warpFreq, v * p.warpFreq + t * p.warpSpeed);
  const wv = snoise(u * p.warpFreq + 37.2 + 11.7, v * p.warpFreq - t * p.warpSpeed + 11.7);
  u += p.warp * wu;
  v += p.warp * wv;
  const ridge = Math.sin((u * Math.cos(p.ridgeAngle) + v * Math.sin(p.ridgeAngle)) * p.ridgeFreq + t * p.ridgeSpeed);
  const crate = Math.sin(u * p.crateFreq + t * p.crateSpeed) * Math.sin(v * p.crateFreq - t * p.crateSpeed * 0.7);
  const noise = snoise(u * p.noiseFreq + t * p.noiseSpeed, v * p.noiseFreq - t * p.noiseSpeed * 0.6);
  const field = (p.ridge * ridge + p.crate * crate + p.noise * noise) / Math.max(p.ridge + p.crate + p.noise, 1e-4);

  const { c, r } = m.globe, reach = r * 1.5;
  const dx = x - c[0], dz = z - c[2];
  const px = x - m.pointer[0], pz = z - m.pointer[1], soft = Math.max(p.hoverRadius, 0.1);
  const lift = p.hoverLift * m.pointer[2] * Math.exp(-(px * px + pz * pz) / (soft * soft));
  return (field + lift + ripple * p.rippleAmp) * p.amp + p.well * Math.exp(-(dx * dx + dz * dz) / (reach * reach));
}

/** The same as it is drawn: straight between the mesh's corners, cut along the mesh's diagonal. For feet. */
export function meshAt(x: number, z: number, p: Settings, m: Moment): number {
  const cell = p.size / p.segments, u = (x + p.size / 2) / cell, v = (z + p.size / 2) / cell;
  const i = Math.floor(u), j = Math.floor(v), fx = u - i, fz = v - j;
  const at = (a: number, b: number) => groundAt((i + a) * cell - p.size / 2, (j + b) * cell - p.size / 2, p, m);
  const b = at(0, 1), d = at(1, 0);
  if (fx + fz < 1) { const a = at(0, 0); return a + fx * (d - a) + fz * (b - a); }
  const c = at(1, 1);
  return c + (1 - fx) * (b - c) + (1 - fz) * (d - c);
}
