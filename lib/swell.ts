/**
 * How the letters of "drawing" grow and shrink in the intro: bonneflips-shop's
 * logo effect (lib/swell.ts there). Each letter starts thin and fattens in
 * fits and starts (a surge, a sag, a second surge), then goes on swelling and
 * thinning. Every length, weight and curve is drawn per letter, so no two move
 * together.
 *
 * There a script sets the weights. Here they are written out as CSS, so the
 * letters move before any script has arrived; the draw is from a fixed seed,
 * or server and browser would not agree on it.
 */

/* ------------------------------------------------------------- tunables */

/** Weights on Switzer's scale, as in bonneflips-shop. */
const SWELL = {
  thin: 100,
  /** The first surge, the sag after it, and full size: [from, to] weights. */
  surge: [380, 640],
  sag: [50, 170],
  full: [800, 900],
  /** ms for each of those three. */
  surgeMs: [283, 567],
  sagMs: [150, 350],
  fullMs: [367, 700],
  /** Once grown: how thin and how fat it goes, in turns, and ms for each turn. */
  lean: [340, 580],
  fat: [700, 900],
  turnMs: [533, 1300],
} as const;

/** How fast that plays, 1 being the lengths above. The bonneflips intro's own. */
const PACE = 0.9;
/** Turns drawn before they are played back the other way. Even, plus the start. */
const TURNS = 10;

/** Switzer goes from 100 to 900 and Plex Mono from 100 to 700: thinnest to thinnest, fattest to fattest. */
const plex = (w: number) => (100 + ((w - 100) * 600) / 800).toFixed(0);

/** Smoothstep, ease-out and ease-in-out, all cubic. */
const CURVES = [
  "cubic-bezier(.333,0,.667,1)",
  "cubic-bezier(.333,1,.667,1)",
  "cubic-bezier(.65,0,.35,1)",
];
/** For a letter coming to rest. */
export const SETTLE_CURVE = CURVES[0]!;

/** Random numbers that are the same every time (mulberry32). */
const dice = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** The CSS that makes the i-th letter found by `selector(i)` swell, for `count` letters. */
export function swellCss(count: number, selector: (i: number) => string): string {
  let css = "";
  for (let i = 0; i < count; i++) {
    const roll = dice(i + 1);
    const between = ([a, b]: readonly [number, number]) => a + roll() * (b - a);
    const step = (to: number, ms: readonly [number, number]) =>
      ({ to, ms: between(ms) / PACE, curve: CURVES[Math.floor(roll() * CURVES.length)]! });
    const frames = (name: string, from: number, steps: ReturnType<typeof step>[]) => {
      const total = steps.reduce((s, x) => s + x.ms, 0);
      let at = 0, weight = from, keys = "";
      for (const s of steps) {
        keys += `${((at / total) * 100).toFixed(2)}%{font-weight:${plex(weight)};animation-timing-function:${s.curve}}`;
        at += s.ms;
        weight = s.to;
      }
      css += `@keyframes ${name}{${keys}to{font-weight:${plex(weight)}}}`;
      return total.toFixed(0);
    };

    const surge = between(SWELL.surge), full = between(SWELL.full);
    const grow = frames(`grow-${i}`, SWELL.thin, [
      step(surge, SWELL.surgeMs),
      step(surge - between(SWELL.sag), SWELL.sagMs),
      step(full, SWELL.fullMs),
    ]);
    const swell = frames(`swell-${i}`, full, Array.from({ length: TURNS }, (_, n) =>
      step(between(n % 2 ? SWELL.fat : SWELL.lean), SWELL.turnMs)));
    css += `${selector(i)}{animation:grow-${i} ${grow}ms both,swell-${i} ${swell}ms ${grow}ms infinite alternate}`;
  }
  return css;
}
