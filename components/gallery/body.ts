/**
 * You, seen from outside: a silver figure in one smooth piece, moved by
 * nothing but arithmetic. There are no recorded animations: every frame says
 * where the hips, hands and feet should be (running, in the air, sitting) and
 * the knees and elbows follow. The feet look for the ground themselves, so it
 * runs over the lattice's waves instead of through them, and the stride is
 * measured in distance, so they never slide.
 *
 * world.ts moves it; world-paint.ts draws the `bones`, melted into each other,
 * and the head and face.
 */

import type { Vec } from "./world-paint";
import type { Character } from "./world-settings";

/** All lengths are for a figure 1.8 high; `stature` scales the lot. */
export const BODY = {
  height: 1.8,
  thigh: 0.46,
  shin: 0.46,
  upper: 0.29,
  fore: 0.27,
  hips: 0.93,
  /** Seconds to sit down cross-legged, and to stand up. */
  sit: 0.6,
  /** Hips over the feet's level when sitting. */
  seat: 0.2,
} as const;

/**
 * A limb: from a to b, as thick as `ra` and `rb` at its ends and `belly` more
 * between them, flattened along `side` by `flat`. `melt`: how widely it flows
 * into the others.
 */
export interface Bone { a: Vec; b: Vec; ra: number; rb: number; side: Vec; flat: number; belly: number; melt: number }

/** Its middle and its own directions, right, up and ahead. */
export interface Head { at: Vec; r: Vec; u: Vec; f: Vec }

/** All there is to draw. `scale`: units to one of BODY's. */
export interface Figure { bones: readonly Bone[]; head: Head; scale: number }

export interface Motion {
  /** Between the feet. */
  at: Vec;
  heading: number;
  /** Units a second, over the ground and up. */
  speed: number;
  rise: number;
  /** Radians a second. */
  turning: number;
  grounded: boolean;
  sitting: boolean;
  /** Off the ground because it flies, not because it jumped. */
  flying: boolean;
  stature: number;
  /** Its build and its ways, from the panel's Body page. */
  form: Character;
  /** Nothing sways (reduced motion) (reduced motion). */
  calm: boolean;
  ground: (x: number, z: number) => number;
}

const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec): Vec => { const s = size(a) || 1; return [a[0] / s, a[1] / s, a[2] / s]; };
const mixVec = (a: Vec, b: Vec, k: number): Vec => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];

/** The joint between two lengths that reach from `a` towards `b`, bent towards `pole`; and where the end gets to. */
function reach(a: Vec, b: Vec, l1: number, l2: number, pole: Vec): { mid: Vec; end: Vec } {
  const to = sub(b, a), far = size(to), d = clamp(far, 0.05, (l1 + l2) * 0.999), dir = unit(to);
  const along = (l1 * l1 - l2 * l2 + d * d) / (2 * d), out = Math.sqrt(Math.max(0, l1 * l1 - along * along));
  const side = unit(add(pole, dir, -dot(pole, dir)));
  return { mid: add(add(a, dir, along), side, out), end: add(a, dir, d) };
}

export class Body {
  /** Where in the stride, radians. */
  private step = 0;
  private speed = 0;
  private lean = 0;
  private bank = 0;
  private air = 0;
  private sit: number;
  /** Share of the way to lying stretched out in the air. */
  private fly = 0;
  private squash = 0;
  private wasGrounded = true;
  private fall = 0;
  private clock = 0;
  /** Its own height over uneven ground, following softly. */
  private level: number | null = null;

  constructor(sitting: boolean) { this.sit = sitting ? 1 : 0; }

  /** Share of the way down to sitting. */
  get seated() { return this.sit; }

  move(dt: number, m: Motion): Figure {
    const s = m.stature / BODY.height, v = m.speed / s, g = m.form;
    if (!m.calm) this.clock += dt;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    this.speed += (v - this.speed) * ease(12);
    this.sit = clamp(this.sit + ((m.sitting ? 1 : -1.4) * dt) / BODY.sit, 0, 1);
    this.fly += ((m.flying && !m.sitting ? 1 : 0) - this.fly) * ease(5);
    this.air += ((m.grounded || m.sitting ? 0 : 1) - this.air) * ease(m.grounded ? 18 : 9);
    if (m.grounded && !this.wasGrounded && !m.sitting) this.squash = clamp((-this.fall / s / 22) * g.landing, 0.08 * g.landing, 0.5);
    this.wasGrounded = m.grounded;
    this.fall = m.rise;
    this.squash *= Math.exp(-6 * dt);

    const go = this.speed, sit = smooth(0, 1, this.sit), up = 1 - sit;
    const walk = smooth(0.15, 1.2, go), run = smooth(1.8, 4.5, go), sprint = smooth(6, 10, go);
    const cycle = mix(mix(1.3, 3.1, run), 4.6, sprint) * g.legLength * g.stride;
    if (m.grounded) this.step = (this.step + (v / cycle) * Math.PI * 2 * dt) % (Math.PI * 2);
    const th = this.step, t = this.clock, fly = this.fly, loose = Math.max(sit, fly);

    this.lean += ((sit > 0.5 ? clamp(go * 0.035, 0, 0.55) : fly > 0.5 ? clamp(go * 0.12, 0, 1.3) : mix(0.02, mix(0.17, 0.3, sprint), run)) * g.lean - this.lean) * ease(6);
    this.bank += (clamp(m.turning * (loose > 0.5 ? 0.22 : 0.05) * Math.min(1, go / 4), -0.5, 0.5) - this.bank) * ease(6);

    // The body's own directions: right, up, ahead. Sitting it tips over whole; on its feet only from the hips up.
    const sh = Math.sin(m.heading), ch = Math.cos(m.heading);
    const R: Vec = [ch, 0, sh], F: Vec = [sh, 0, -ch], U: Vec = [0, 1, 0];
    const tip = (lean: number, bank: number, twist: number) => {
      const f = add(add([0, 0, 0], F, Math.cos(twist)), R, Math.sin(twist));
      const r = add(add([0, 0, 0], R, Math.cos(twist)), F, -Math.sin(twist));
      const up1 = add(add([0, 0, 0], U, Math.cos(lean)), f, Math.sin(lean));
      const f1 = add(add([0, 0, 0], f, Math.cos(lean)), U, -Math.sin(lean));
      return {
        r: add(add([0, 0, 0], r, Math.cos(bank)), up1, -Math.sin(bank)),
        u: add(add([0, 0, 0], up1, Math.cos(bank)), r, Math.sin(bank)), f: f1,
      };
    };
    type Frame = ReturnType<typeof tip>;
    const from = (o: Vec, f: Frame, x: number, y: number, z: number): Vec => add(add(add(o, f.r, x * s), f.u, y * s), f.f, z * s);
    const upright: Frame = { r: R, u: U, f: F };

    const beat = Math.cos(th), swing = walk * up * (1 - this.air);
    const low = tip(this.lean * loose, this.bank * loose, -0.16 * beat * swing * g.twist);
    const top = tip(this.lean + this.squash * 0.9 * up, this.bank, 0.22 * beat * swing * mix(0.6, 1, run) * g.twist);

    /* hips */
    const breath = Math.sin(t * 1.7) * 0.006 * g.breath, hover = Math.sin(t * 1.5) * 0.045 * loose * (m.grounded ? 0 : 1) * g.breath;
    const bob = Math.cos(2 * th) * mix(0.018, 0.05, run) * swing * g.bounce;
    const stand = 0.075 + (BODY.hips - 0.075) * g.legLength;
    const hipY = mix(Math.max(0.3 * stand, stand - (0.015 * walk + 0.07 * run) * g.legLength + bob - this.squash * g.legLength), BODY.seat, sit) + hover;
    // Its weight shifts from foot to foot when it stands.
    const idle = (1 - walk) * up * (1 - this.air), shift = Math.sin(t * 0.6) * 0.02 * idle * g.breath;
    // Bumps in the ground are for the feet; the body glides over them.
    if (this.level === null || !m.grounded || m.sitting) this.level = m.at[1];
    this.level = clamp(this.level + (m.at[1] - this.level) * ease(13), m.at[1] - 0.16 * s, m.at[1] + 0.16 * s);
    const hips = from([m.at[0], this.level, m.at[2]], upright, shift, hipY, 0);

    const bones: Bone[] = [];
    /** Limbs this many times as thick as designed. */
    const made = (by: number) => (a: Vec, b: Vec, ra: number, rb: number, side: Vec, flat = 1, belly = 0, melt = 0.05) =>
      void bones.push({ a, b, ra: ra * by * s, rb: rb * by * s, side, flat, belly: belly * by * s, melt: Math.max(0.003, melt * g.melt) * s });
    // Muscles swell, and stand further out from the bone.
    const swell = 0.6 + 0.4 * g.muscle, proud = g.muscle;

    /* legs */
    const knees: Vec[] = [];
    const leg_ = made(g.build * g.legThick), thighs = made(g.build * g.legThick * swell), feet = made(g.foot), long = g.legLength;
    for (const k of [-1, 1]) {
      const phase = th + (k > 0 ? Math.PI : 0), c = Math.cos(phase), rise0 = Math.max(0, -Math.sin(phase)), up0 = rise0 * rise0 * (3 - 2 * rise0);
      const hip = from(hips, low, k * 0.095 * g.hips, -0.02, 0);
      // Down and back while it carries, up and through while it does not, the heel kicked up behind.
      const stride = mix(mix(0.29, 0.52, run), 0.66, sprint) * walk * long * g.stride;
      const lift = up0 * (1 - 0.65 * c * run) * mix(0.09, mix(0.34, 0.46, sprint), run) * walk * long * g.knees;
      let foot = from(m.at, upright, k * mix(0.12, 0.07, run) * g.hips, 0.075 + lift, stride * c + 0.02);
      const floor = m.ground(foot[0], foot[2]) + 0.075 * s;
      if (m.grounded) foot = [foot[0], clamp(floor + lift * s, foot[1] - 0.5 * s, foot[1] + 0.45 * s), foot[2]];
      const kick = Math.sin(t * 9 + k) * 0.05 * smooth(6, 14, -m.rise / s);
      const flying = from(hips, low, k * 0.13 * g.hips, mix(k > 0 ? -0.52 : -0.7, -0.88, fly) * long, (mix(k > 0 ? 0.24 : -0.26, k * 0.05, fly) + kick) * long);
      foot = mixVec(foot, flying, this.air);
      // Cross-legged, each foot under the other knee.
      const crossed = from(hips, low, -k * 0.15 * long, k > 0 ? -0.1 : -0.13, (k > 0 ? 0.33 : 0.25) * long);
      foot = mixVec(foot, crossed, sit);
      const pole = mixVec(add(low.f, low.r, k * 0.12), add(add(low.r.map((q) => q * k) as Vec, low.f, 0.45), low.u, 0.05), sit);
      const leg = reach(hip, foot, BODY.thigh * long * s, BODY.shin * long * s, pole);
      knees.push(leg.mid);
      const toe = mix(up0 * mix(0.35, 0.9, run) * walk, 0.7, this.air) * up;
      const ahead = mixVec(low.f, add(low.r.map((q) => q * -k) as Vec, low.f, 0.5), sit);
      const tipOf = add(add(leg.end, unit(ahead), 0.17 * g.foot * s * Math.cos(toe)), U, -0.17 * g.foot * s * Math.sin(toe) - 0.025 * s * up);
      // Muscles lie along the bones: the front of the thigh, the back of the calf.
      const thigh = sub(leg.mid, hip), shin = sub(leg.end, leg.mid);
      const square = (v: Vec, along: Vec) => { const d = unit(along); return unit(add(v, d, -dot(v, d))); };
      const front = square(sit > 0.5 ? low.f : pole, thigh), calf = square(add([0, 0, 0], sit > 0.5 ? low.f : pole, -1), shin);
      const on1 = (q: number, out: number, x = 0) => add(add(add(hip, thigh, q), front, out * proud * s), low.r, x * k * s);
      const on2 = (q: number, out: number, x = 0) => add(add(add(leg.mid, shin, q), calf, out * proud * s), low.r, x * k * s);
      leg_(hip, leg.mid, 0.092, 0.056, low.r, 1, 0.006, 0.09);
      thighs(on1(0.16, 0.03, 0.022), on1(0.8, 0.02, 0.02), 0.056, 0.038, low.r, 1, 0.014, 0.05);
      thighs(on1(0.3, 0.026, -0.03), on1(0.88, 0.016, -0.022), 0.046, 0.036, low.r, 1, 0.01, 0.05);
      leg_(on1(0.985, 0.014), on1(1.03, 0.008), 0.044, 0.042, low.r, 1, 0, 0.055);
      leg_(leg.mid, leg.end, 0.05, 0.035, low.r, 1, 0.003, 0.06);
      thighs(on2(0.14, 0.022), on2(0.56, 0.012), 0.047, 0.026, low.r, 1, 0.013, 0.055);
      const seat = add(low.f, low.u, 0.25);
      thighs(from(hips, low, k * 0.06 * g.hips, 0.0, -0.045), add(add(hip, thigh, 0.13), unit(seat), -0.04 * s), 0.08, 0.072, low.r, 1, 0, 0.05);
      feet(add(leg.end, unit(ahead), -0.03 * s), tipOf, 0.041, 0.028, low.r, 1.15, 0, 0.07);
    }

    /* trunk */
    const waist = from(hips, low, 0, 0.08, 0), chest = from(waist, top, 0, 0.36 * g.torso + breath, 0.01);
    const trunk = made(g.build), wide = g.chest, slim = g.waist, tall = g.torso;
    trunk(from(hips, low, -0.05 * g.hips, 0, 0), from(hips, low, 0.05 * g.hips, 0, 0), 0.096 * mix(1, g.hips, 0.5), 0.096 * mix(1, g.hips, 0.5), low.f, 0.95, 0, 0.09);
    trunk(waist, chest, 0.112 * slim, 0.164 * wide, top.f, 0.68, 0, 0.13);
    for (const k of [-1, 1]) {
      const at = (o: Vec, x: number, y: number, z: number) => from(o, top, k * x, y, z);
      const chestal = made(g.build * wide * swell), sides = made(g.build * mix(wide, slim, 0.5) * swell), front = made(g.build * slim * swell);
      const out = 0.8 + 0.2 * proud;
      chestal(at(chest, 0.062 * wide, -0.014, 0.076 * wide * out), at(chest, 0.142 * wide, 0.03, 0.05 * wide * out), 0.069, 0.05, top.f, 0.78, 0, 0.024); // chest
      sides(at(chest, 0.128 * wide * out, 0.0, -0.03), at(waist, 0.07 * slim, 0.08 * tall, -0.02), 0.068, 0.036, top.f, 0.8, 0.008, 0.06); // back, down the side
      sides(at(chest, 0.05 * wide, 0.02, -0.075 * wide * out), at(waist, 0.034 * slim, -0.02, -0.06 * slim), 0.046, 0.036, top.f, 0.7, 0, 0.04); // either side of the spine
      made(g.build * swell)(at(chest, 0.022, 0.16, -0.022), at(chest, 0.17 * g.shoulders, 0.075, -0.012), 0.04, 0.046, top.f, 1, 0, 0.09); // neck to shoulder
      front(at(waist, 0.034 * slim, -0.03, 0.062 * slim * out), at(waist, 0.038 * slim, 0.21 * tall, 0.092 * mix(slim, wide, 0.5) * out), 0.037, 0.038, top.f, 0.66, 0.002, 0.022); // belly
    }
    if (g.belly > 0) trunk(from(waist, top, 0, 0.05, 0.02 + 0.06 * g.belly), from(waist, top, 0, 0.13 * tall, 0.02 + 0.055 * g.belly), 0.09 + 0.09 * g.belly, 0.08 + 0.08 * g.belly, top.f, 1, 0, 0.08);
    // The head stays level while the rest leans, looking where it goes.
    const neck = from(chest, top, 0, 0.13, 0), look = tip(this.lean * 0.35, this.bank * 0.5, 0);
    const head = from(neck, look, 0, 0.06 + 0.11 * g.head * g.headLong + 0.12 * (g.neck - 1), 0.025);
    trunk(from(chest, top, 0, 0.05, -0.005), from(head, look, 0, -0.045 * g.head, -0.022 * g.head), 0.066, 0.054, top.f, 1, 0, 0.09);

    /* arms */
    const arm_ = made(g.build * g.armThick), biceps = made(g.build * g.armThick * swell), palm = made(g.hand), reach_ = g.armLength;
    [-1, 1].forEach((k, i) => {
      const shoulder = from(chest, top, k * 0.205 * g.shoulders, 0.05 + breath, -0.005);
      // Against the leg on the same side; the elbows close as it speeds up.
      const c = -Math.cos(th + (k > 0 ? Math.PI : 0));
      const a = c * mix(0.35, mix(0.75, 1.05, sprint), run) * walk * g.arms - 0.12 * run + 0.03;
      const bend = (mix(0.22, mix(1.45, 1.6, sprint), run) + 0.25 * c * run) * g.elbows;
      const out = 0.11 + 0.05 * run;
      const down = (o: Vec, angle: number, l: number, w: number) => from(o, top, k * w * l, -Math.cos(angle) * l, Math.sin(angle) * l);
      const elbow = down(shoulder, a, BODY.upper * reach_, out), hand0 = down(elbow, a + bend, BODY.fore * reach_, out * -0.6 * run);
      const wave = Math.sin(t * 8 + k * 1.3) * 0.12 * smooth(6, 14, -m.rise / s);
      // Falling, arms out; flying stretched out, both along the body and a little back.
      const spread = mixVec(from(shoulder, top, k * 0.42 * reach_, (0.04 + wave) * reach_, (0.14 - k * 0.1) * reach_), from(shoulder, top, k * 0.2 * reach_, -0.48 * reach_, -0.1 * reach_), fly);
      const rest = add(add(knees[i]!, low.u, 0.085 * s), low.r, -k * 0.03 * s);
      let hand = mixVec(hand0, spread, this.air);
      hand = mixVec(hand, rest, sit);
      const back = unit(sub(elbow, mixVec(shoulder, hand0, 0.5)));
      const pole = mixVec(back, add(top.r.map((q) => q * k) as Vec, top.f, -0.5), Math.max(sit, this.air));
      const arm = reach(shoulder, hand, BODY.upper * reach_ * s, BODY.fore * reach_ * s, pole);
      const on = add(arm.end, unit(sub(arm.end, arm.mid)), 0.07 * g.hand * s);
      const upper = sub(arm.mid, shoulder), fore = sub(arm.end, arm.mid);
      const inner = unit(add(sub(mixVec(shoulder, arm.end, 0.5), arm.mid), top.f, 0.02 * s));
      const along = (o: Vec, l: Vec, q: number, out: number) => add(add(o, l, q), inner, out * proud * s);
      arm_(shoulder, arm.mid, 0.054, 0.038, top.r, 1, 0, 0.06);
      biceps(along(shoulder, upper, -0.02, 0), along(shoulder, upper, 0.36, 0), 0.073, 0.042, top.f, 1, 0.006, 0.055);
      biceps(along(shoulder, upper, 0.36, 0.014), along(shoulder, upper, 0.82, 0.01), 0.04, 0.034, top.r, 1, 0.011, 0.036);
      biceps(along(shoulder, upper, 0.3, -0.016), along(shoulder, upper, 0.75, -0.012), 0.041, 0.032, top.r, 1, 0.008, 0.036);
      arm_(arm.mid, arm.end, 0.043, 0.026, top.r, 1, 0.011, 0.055);
      palm(arm.end, on, 0.032, 0.026, top.r, 0.62, 0.005, 0.045);
      palm(add(arm.end, unit(fore), 0.02 * g.hand * s), add(add(on, unit(fore), -0.005 * g.hand * s), top.f, 0.032 * g.hand * s), 0.014, 0.012, top.r, 1, 0, 0.025);
    });

    return { bones, scale: s, head: { at: head, ...look } };
  }
}
