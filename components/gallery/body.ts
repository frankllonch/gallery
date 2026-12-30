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

/** Half of its bottom. */
export interface Seat { at: Vec; r: number }

/** The body in parts, left before right. At most `BONES` bones in all. */
export const PARTS = ["belly", "chest", "legL", "legR", "footL", "footR", "armL", "armR", "handL", "handR"] as const;
export const BONES = 152;

/** All there is to draw. `groups`: the bones of each of PARTS; `split`: how softly the two halves of its bottom meet; `scale`: units to one of BODY's. */
export interface Figure { groups: readonly (readonly Bone[])[]; seat: readonly Seat[]; split: number; head: Head; scale: number }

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
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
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
  /** Either half of its bottom, behind the rest on a spring: how far off, how fast. */
  private cheeks = [{ off: 0, speed: 0 }, { off: 0, speed: 0 }];
  private hipAt: number | null = null;
  private hipSpeed = 0;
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
    const under = [this.lean * loose, this.bank * loose, -0.16 * beat * swing * g.twist] as const;
    const over = [this.lean + this.squash * 0.9 * up, this.bank, 0.22 * beat * swing * mix(0.6, 1, run) * g.twist] as const;
    const low = tip(...under), top = tip(...over);
    // The back bends in the middle.
    const half = tip((under[0] + over[0]) / 2, (under[1] + over[1]) / 2, (under[2] + over[2]) / 2);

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

    /** Bones by the part of the body they are in: a ray that misses the part need not look at them. */
    const groups: Bone[][] = PARTS.map(() => []);
    let part: Bone[] = groups[0]!;
    const into = (name: (typeof PARTS)[number], k = 0) => { part = groups[PARTS.indexOf(name) + (k > 0 ? 1 : 0)]!; };
    /** Limbs this many times as thick as designed. */
    const made = (by: number) => (a: Vec, b: Vec, ra: number, rb: number, side: Vec, flat = 1, belly = 0, melt = 0.05) =>
      void part.push({ a, b, ra: ra * by * s, rb: rb * by * s, side, flat, belly: belly * by * s, melt: Math.max(0.003, melt * g.melt) * s });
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
      // Muscles lie along the bones: the front of the thigh, the back of the calf.
      const thigh = sub(leg.mid, hip), shin = sub(leg.end, leg.mid);
      const square = (v: Vec, along: Vec) => { const d = unit(along); return unit(add(v, d, -dot(v, d))); };
      const front = square(sit > 0.5 ? low.f : pole, thigh), calf = square(add([0, 0, 0], sit > 0.5 ? low.f : pole, -1), shin);
      const on1 = (q: number, out: number, x = 0) => add(add(add(hip, thigh, q), front, out * proud * s), low.r, x * k * s);
      const on2 = (q: number, out: number, x = 0) => add(add(add(leg.mid, shin, q), calf, out * proud * s), low.r, x * k * s);
      into("legL", k);
      const knee = leg.mid, half1 = on1(0.5, 0);
      leg_(hip, half1, 0.09, 0.07, low.r, 1, 0, 0.09);
      leg_(half1, knee, 0.07, 0.054, low.r, 1, 0, 0.02);
      thighs(on1(0.16, 0.028, 0.026), on1(0.8, 0.018, 0.024), 0.05, 0.034, low.r, 1, 0.012, 0.045); // front, outside
      thighs(on1(0.36, 0.024, -0.03), on1(0.9, 0.016, -0.022), 0.04, 0.034, low.r, 1, 0.01, 0.045); // front, inside
      thighs(on1(0.2, 0.038, -0.002), on1(0.72, 0.028, 0), 0.042, 0.032, low.r, 1, 0.008, 0.04); // front, middle
      thighs(on1(0.2, -0.032, 0.02), on1(0.88, -0.016, 0.022), 0.044, 0.026, low.r, 1, 0.01, 0.045); // behind, outside
      thighs(on1(0.2, -0.032, -0.022), on1(0.88, -0.016, -0.02), 0.044, 0.026, low.r, 1, 0.01, 0.045); // behind, inside
      thighs(on1(0.08, 0, -0.03), on1(0.5, 0, -0.022), 0.046, 0.034, low.r, 1, 0, 0.06); // inside
      thighs(from(hips, low, k * 0.082 * g.hips, 0.05, -0.012), on1(0.1, -0.008, 0.024), 0.056, 0.062, low.r, 1, 0, 0.07); // side of the hip
      leg_(on1(0.975, 0.016), on1(1.03, 0.01), 0.037, 0.034, low.r, 1, 0, 0.04); // kneecap
      leg_(knee, leg.end, 0.047, 0.032, low.r, 1, 0, 0.055);
      thighs(on2(0.12, 0.022, 0.016), on2(0.5, 0.012, 0.01), 0.036, 0.02, low.r, 1, 0.01, 0.04); // calf, outside
      thighs(on2(0.12, 0.022, -0.018), on2(0.56, 0.012, -0.01), 0.038, 0.022, low.r, 1, 0.011, 0.04); // calf, inside
      thighs(on2(0.16, -0.014, 0.012), on2(0.72, -0.006, 0.004), 0.027, 0.02, low.r, 1, 0.004, 0.04); // shin
      leg_(on2(0.95, 0), on2(1.03, 0), 0.034, 0.034, low.r, 1, 0, 0.04); // ankle

      /* foot: the toes stay on the ground as the heel comes off it */
      into("footL", k);
      const level = unit(ahead), across = unit(cross(level, U)), z = g.foot * s;
      const pitched = (angle: number): [Vec, Vec] => [
        add(add([0, 0, 0], level, Math.cos(angle)), U, -Math.sin(angle)), add(add([0, 0, 0], U, Math.cos(angle)), level, Math.sin(angle)),
      ];
      const [fore0, over0] = pitched(toe), [fore1, over1] = pitched(toe * (m.grounded ? 0.25 : 1.15));
      // `out` is away from the other foot.
      const on3 = (o: Vec, f: Vec, u: Vec, out: number, y: number, q: number) => add(add(add(o, f, q * z), u, y * z), across, k * out * z);
      const sole = (out: number, y: number, q: number) => on3(leg.end, fore0, over0, out, y, q);
      feet(sole(0, -0.028, -0.036), sole(0, -0.036, -0.014), 0.034, 0.036, across, 1, 0, 0.04); // heel
      feet(sole(0, -0.006, 0.012), sole(-0.014, -0.044, 0.1), 0.036, 0.027, across, 1.1, 0, 0.05); // instep
      feet(sole(0.012, -0.04, 0), sole(0.024, -0.05, 0.092), 0.028, 0.022, across, 1, 0, 0.04); // outer edge
      [-0.03, -0.007, 0.01, 0.025, 0.038].forEach((x, i) => {
        const ball = sole(x, -0.052 + (i ? 0 : 0.003), 0.112 - i * i * 0.0016), l = [0.042, 0.036, 0.032, 0.027, 0.022][i]!, thick = [0.0185, 0.0135, 0.013, 0.0125, 0.012][i]!;
        const end = on3(ball, fore1, over1, i ? 0.001 * i : 0.002, 0, l);
        if (i) return feet(ball, end, thick, thick, across, 1, 0, 0.012);
        const mid = mixVec(ball, end, 0.5);
        feet(ball, mid, thick, thick * 0.95, across, 1, 0, 0.014);
        feet(mid, end, thick * 0.95, thick * 1.05, across, 1, 0, 0.01);
      });
    }

    /* trunk */
    into("belly");
    const tall = g.torso, wide = g.chest, slim = g.waist, trunk = made(g.build);
    const waist = from(hips, low, 0, 0.08, 0), mid = from(waist, half, 0, 0.17 * tall, 0.006), chest = from(mid, top, 0, 0.19 * tall + breath, 0.004);
    const girth = mix(slim, wide, 0.5), out = 0.8 + 0.2 * proud;
    trunk(from(hips, low, -0.05 * g.hips, 0, 0), from(hips, low, 0.05 * g.hips, 0, 0), 0.09 * mix(1, g.hips, 0.5), 0.09 * mix(1, g.hips, 0.5), low.f, 0.92, 0, 0.09);
    trunk(waist, mid, 0.11 * slim, 0.132 * girth, half.f, 0.7, 0, 0.12);
    const front = made(g.build * slim * swell), sides = made(g.build * girth * swell);
    for (const k of [-1, 1]) {
      // The belly in three rows, then the flank, and the long muscle by the spine.
      [[-0.03, 0.062], [0.052, 0.074], [0.132, 0.084]].forEach(([y, z], i) => {
        const o = (x: number) => from(waist, half, k * x * slim, y! * tall, z! * mix(slim, girth, i / 2) * out);
        front(o(0.022), o(0.043), 0.031, 0.027, half.f, 0.7, 0, 0.016);
      });
      sides(from(mid, half, k * 0.088 * girth, -0.01, 0.03), from(waist, low, k * 0.078 * slim, -0.04, 0.026), 0.042, 0.04, half.f, 0.85, 0, 0.05);
      sides(from(mid, half, k * 0.036 * girth, 0, -0.064 * out), from(waist, low, k * 0.034 * slim, -0.02, -0.056 * slim), 0.036, 0.034, half.f, 0.75, 0, 0.035);
    }
    if (g.belly > 0) trunk(from(waist, top, 0, 0.05, 0.02 + 0.06 * g.belly), from(waist, top, 0, 0.13 * tall, 0.02 + 0.055 * g.belly), 0.09 + 0.09 * g.belly, 0.08 + 0.08 * g.belly, half.f, 1, 0, 0.08);

    into("chest");
    trunk(mid, chest, 0.132 * girth, 0.158 * wide, top.f, 0.7, 0, 0.1);
    trunk(from(chest, top, -0.075 * g.shoulders, 0.045, -0.008), from(chest, top, 0.075 * g.shoulders, 0.045, -0.008), 0.088, 0.088, top.f, 0.8, 0, 0.09);
    const chestal = made(g.build * wide * swell), upper_ = made(g.build * swell);
    for (const k of [-1, 1]) {
      const at = (x: number, y: number, z: number) => from(chest, top, k * x, y, z), w = wide;
      chestal(at(0.056 * w, -0.03, 0.08 * w * out), at(0.128 * w, -0.012, 0.06 * w * out), 0.058, 0.05, top.f, 0.78, 0, 0.035); // chest, below
      chestal(at(0.05 * w, 0.026, 0.07 * w * out), at(0.15 * w, 0.044, 0.04 * w * out), 0.052, 0.046, top.f, 0.8, 0, 0.055); // chest, above
      sides(at(0.128 * w * out, 0, -0.03), from(mid, half, k * 0.1 * girth, 0.05, -0.025), 0.062, 0.05, top.f, 0.8, 0.004, 0.055); // back, down the side
      sides(from(mid, half, k * 0.1 * girth, 0.05, -0.025), from(waist, half, k * 0.07 * slim, 0.07 * tall, -0.02), 0.05, 0.034, top.f, 0.8, 0, 0.04);
      sides(at(0.04 * w, 0.02, -0.074 * w * out), from(mid, half, k * 0.036 * girth, 0, -0.064 * out), 0.04, 0.036, top.f, 0.7, 0, 0.035); // by the spine
      sides(at(0.126 * w, -0.085, 0.042 * w), from(mid, half, k * 0.104 * girth, 0.03, 0.05), 0.03, 0.026, top.f, 0.8, 0, 0.022); // ribs
      upper_(at(0.088 * w, 0.045, -0.078 * out), at(0.1 * w, -0.045, -0.072 * out), 0.038, 0.028, top.f, 0.75, 0, 0.03); // shoulder blade
      upper_(at(0.03, 0.09, -0.06 * out), at(0.026, -0.05, -0.078 * out), 0.036, 0.024, top.f, 0.75, 0, 0.035); // between them
      upper_(at(0.022, 0.15, -0.02), at(0.165 * g.shoulders, 0.07, -0.012), 0.036, 0.044, top.f, 1, 0, 0.08); // neck to shoulder
      trunk(at(0.02, 0.088, 0.056), at(0.155 * g.shoulders, 0.09, 0.02), 0.016, 0.018, top.f, 1, 0, 0.03); // collarbone
    }
    // The head stays level while the rest leans, looking where it goes.
    const neck = from(chest, top, 0, 0.13, 0), look = tip(this.lean * 0.35, this.bank * 0.5, 0);
    const head = from(neck, look, 0, 0.06 + 0.11 * g.head * g.headLong + 0.12 * (g.neck - 1), 0.025);
    trunk(from(chest, top, 0, 0.05, -0.005), from(head, look, 0, -0.045 * g.head, -0.022 * g.head), 0.066, 0.054, top.f, 1, 0, 0.09);
    trunk(from(chest, top, 0, 0.09, 0.012), from(head, look, 0, -0.06 * g.head, 0.004 * g.head), 0.046, 0.042, top.f, 1, 0, 0.04);
    for (const k of [-1, 1]) trunk(from(chest, top, k * 0.018, 0.085, 0.05), from(head, look, k * 0.044 * g.head, -0.04 * g.head, -0.014 * g.head), 0.015, 0.019, top.f, 1, 0, 0.03);

    /* its bottom: two halves, each on a spring of its own */
    const hipNow = hips[1] / s;
    if (dt > 0.001) {
      const speed = clamp((hipNow - (this.hipAt ?? hipNow)) / dt, -6, 6), push = clamp((speed - this.hipSpeed) / dt, -60, 60);
      this.hipSpeed = speed;
      this.cheeks.forEach((c, i) => {
        // The leg it is on pushes it up as it takes the weight.
        const own = Math.sin(th + (i ? Math.PI : 0)) * swing * mix(3, 9, run);
        for (let n = 0; n < 2; n++) {
          c.speed += (-420 * c.off - 13 * c.speed - (push * 0.5 + own)) * Math.min(dt, 0.04) * 0.5;
          c.off += c.speed * Math.min(dt, 0.04) * 0.5;
        }
        c.off = clamp(c.off, -0.06, 0.06);
      });
    }
    this.hipAt = hipNow;
    const round = 0.082 * g.butt * mix(1, g.build, 0.5);
    const seat = this.cheeks.map((c, i): Seat => {
      const k = i ? 1 : -1, forth = clamp(Math.sin(th + (i ? 0 : Math.PI)) * swing, -1, 1) * 0.01;
      const at = from(hips, low, k * (0.045 + 0.02 * g.buttSplit) * mix(1, g.hips, 0.6) * mix(1, g.butt, 0.6), -0.022 + 0.05 * g.buttLift + (m.calm ? 0 : c.off * g.wobble), -0.052 - 0.02 * g.buttOut * g.butt - forth);
      return { at, r: round * s };
    });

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
      into("armL", k);
      const upper = sub(arm.mid, shoulder), fore = sub(arm.end, arm.mid);
      const inner = unit(add(sub(mixVec(shoulder, arm.end, 0.5), arm.mid), top.f, 0.02 * s)), outer = unit(cross(unit(upper), inner)), turn = dot(outer, top.r) * k < 0 ? -1 : 1;
      const along = (o: Vec, l: Vec, q: number, out: number, x = 0) => add(add(add(o, l, q), inner, out * proud * s), outer, x * turn * s);
      arm_(shoulder, arm.mid, 0.05, 0.036, top.r, 1, 0, 0.06);
      biceps(along(shoulder, upper, -0.03, 0, 0.016), along(shoulder, upper, 0.4, 0, 0.014), 0.06, 0.03, top.f, 1, 0.005, 0.045); // shoulder: side, front, back
      biceps(along(shoulder, upper, -0.02, 0.026), along(shoulder, upper, 0.34, 0.016, 0.006), 0.05, 0.028, top.f, 1, 0.004, 0.03);
      biceps(along(shoulder, upper, -0.02, -0.028), along(shoulder, upper, 0.34, -0.016, 0.006), 0.05, 0.028, top.f, 1, 0.004, 0.03);
      biceps(along(shoulder, upper, 0.36, 0.016), along(shoulder, upper, 0.84, 0.01), 0.036, 0.03, top.r, 1, 0.011, 0.034);
      biceps(along(shoulder, upper, 0.28, -0.018, 0.012), along(shoulder, upper, 0.78, -0.012, 0.008), 0.034, 0.025, top.r, 1, 0.007, 0.03); // behind, in two
      biceps(along(shoulder, upper, 0.28, -0.018, -0.014), along(shoulder, upper, 0.86, -0.012, -0.008), 0.034, 0.025, top.r, 1, 0.007, 0.03);
      arm_(along(shoulder, upper, 0.97, -0.008), along(shoulder, upper, 1.02, -0.008), 0.033, 0.032, top.r, 1, 0, 0.03); // elbow
      arm_(arm.mid, arm.end, 0.036, 0.024, top.r, 1, 0, 0.045);
      biceps(along(arm.mid, fore, -0.04, 0.004, 0.016), along(arm.mid, fore, 0.62, 0.002, 0.004), 0.029, 0.018, top.r, 1, 0.009, 0.035); // forearm, outside
      biceps(along(arm.mid, fore, 0.02, 0.004, -0.014), along(arm.mid, fore, 0.66, 0.002, -0.004), 0.03, 0.018, top.r, 1, 0.009, 0.035); // and inside
      arm_(along(arm.mid, fore, 0.95, 0), along(arm.mid, fore, 1.03, 0), 0.025, 0.025, top.r, 1, 0, 0.03); // wrist

      /* hand: loose, a fist as it runs, spread as it falls; resting on its knees palm up */
      into("handL", k);
      const on = unit(fore), z = g.hand * s;
      const face = mixVec(top.r.map((q) => q * -k) as Vec, low.u, sit), palmTo = unit(add(face, on, -dot(face, on)));
      let wide_ = cross(palmTo, on);
      if (dot(wide_, mixVec(top.f, low.r.map((q) => q * k) as Vec, sit)) < 0) wide_ = wide_.map((q) => -q) as Vec;
      const loose_ = clamp((mix(0.38, 1.12, run * up) * (1 - this.air * 0.8)) * g.curl, 0, 1.4), splay = 0.05 + 0.16 * this.air + 0.05 * sit;
      const inHand = (l: number, x: number, y: number) => add(add(add(arm.end, on, l * z), wide_, x * z), palmTo, y * z);
      palm(inHand(0.014, 0.012, 0), inHand(0.074, 0.021, 0), 0.02, 0.0185, palmTo, 0.68, 0, 0.03);
      palm(inHand(0.014, -0.01, 0), inHand(0.068, -0.02, 0), 0.02, 0.0175, palmTo, 0.68, 0, 0.02);
      for (let f = 0; f < 4; f++) {
        const x = 1.5 - f, l = [0.95, 1.05, 1, 0.8][f]!, thick = [0.0112, 0.0116, 0.0112, 0.01][f]!, ripple = Math.sin(t * 1.3 + f * 0.7 + k) * 0.05 * idle * g.breath;
        let joint = inHand(0.08 - Math.abs(x - 0.5) * 0.003, x * 0.0195, 0);
        [0.034, 0.025, 0.02].forEach((q, j) => {
          const bent = (loose_ + ripple) * [0.45, 1.3, 2]![j]! * (1 + f * 0.06), way = unit(add(add(on.map((v) => v * Math.cos(bent)) as Vec, palmTo, Math.sin(bent)), wide_, x * splay * (1 - loose_ * 0.6)));
          const next = add(joint, way, q * l * z);
          palm(joint, next, thick * (1 - j * 0.05), thick * (0.95 - j * 0.05), top.r, 1, 0, j ? 0.006 : 0.012);
          joint = next;
        });
      }
      const close = Math.min(1, loose_), thumb = [inHand(0.014, 0.018, 0.004), inHand(0.04, 0.038 - 0.006 * close, 0.01 + 0.008 * close), inHand(0.066, 0.046 - 0.02 * close, 0.016 + 0.016 * close), inHand(0.086 - 0.006 * close, 0.046 - 0.034 * close, 0.02 + 0.018 * close)];
      palm(thumb[0]!, thumb[1]!, 0.017, 0.0155, top.r, 1, 0, 0.025);
      palm(thumb[1]!, thumb[2]!, 0.0135, 0.0125, top.r, 1, 0, 0.012);
      palm(thumb[2]!, thumb[3]!, 0.0125, 0.0115, top.r, 1, 0, 0.008);
    });

    return { groups, seat, split: 0.012 / Math.max(0.3, g.buttSplit) * s, scale: s, head: { at: head, ...look } };
  }
}
