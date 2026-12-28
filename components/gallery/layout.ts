/**
 * Where the works stand: a globe, a helix, a wall, or afloat on the ground.
 * Pure geometry, in work heights, round a middle at 0; world.ts gives it a size
 * and a place in the world.
 *
 * On the globe the works sit in rings of latitude, like the tiles of a mirror
 * ball: all the same height, upright, never overlapping. The rings always reach
 * the same latitude, north and south, and past it the globe is open, so no work
 * is ever alone on a pole. With too few works for a globe (a filter, say) they
 * stand in one ring instead.
 */

import type { Formation } from "./world-settings";
import type { Vec } from "./world-paint";

export const LAYOUT = {
  /** Least space between works, in work heights. */
  gap: 0.13,
  /** The latitude the works reach, north and south, radians; past it the globe is open. */
  edge: 1.02,
  /** Widest a work gets, in work heights; a wider one is drawn lower instead. */
  maxAspect: 1.7,
  /** This many works or fewer make a ring instead of a sphere. */
  ringMax: 12,
  /** Radius of the smallest ring, and the space between its works, in work heights. */
  ringMinRadius: 0.95,
  ringGap: 0.2,
  /** The helix: its radius, how much it climbs in a turn, and the space between its works. */
  helixRadius: 2.1,
  helixClimb: 1.3,
  helixGap: 0.25,
  /** How much wider than high the wall is. */
  wallShape: 2.4,
  /** Afloat: how far apart the works are. */
  seaSpread: 1.35,
} as const;

/** A work's place: its middle, and which way its right and its top point. */
export interface Slot { c: Vec; x: Vec; y: Vec }

export interface Layout {
  /** A closed shape has a far side, seen through the gaps, and turns when dragged. */
  closed: boolean;
  /** From the middle to the works, and to the highest of them. */
  radius: number;
  half: number;
  slots: Slot[];
}

export function layoutWorks(formation: Formation, widths: readonly number[]): Layout {
  if (formation === "helix") return layoutHelix(widths);
  if (formation === "wall") return layoutWall(widths);
  if (formation === "sea") return layoutSea(widths);
  const { radius, places, shape } = layoutRings(widths);
  return { closed: true, radius, half: shape === "ring" ? 0.5 : radius, slots: places.map(({ lon, lat }) => facingOut(radius, lon, lat)) };
}

/** Upright on a sphere, its back to the middle. */
function facingOut(r: number, lon: number, lat: number): Slot {
  const sa = Math.sin(lon), ca = Math.cos(lon), sl = Math.sin(lat), cl = Math.cos(lat);
  return { c: [sa * cl * r, sl * r, ca * cl * r], x: [ca, 0, -sa], y: [-sa * sl, cl, -ca * sl] };
}

function layoutHelix(widths: readonly number[]): Layout {
  const r = LAYOUT.helixRadius;
  let at = 0;
  const angles = widths.map((w) => {
    const span = 2 * Math.atan(w / 2 / r) + LAYOUT.helixGap / r;
    at += span;
    return at - span / 2;
  });
  const climb = LAYOUT.helixClimb / TAU, half = (at * climb) / 2;
  return {
    closed: true, radius: r, half: half + 0.5,
    slots: angles.map((a) => { const s = facingOut(r, a, 0); s.c[1] = half - a * climb; return s; }),
  };
}

function layoutWall(widths: readonly number[]): Layout {
  const g = LAYOUT.gap * 1.6, total = widths.reduce((a, w) => a + w + g, 0);
  const rows = Math.max(1, Math.round(Math.sqrt(total / LAYOUT.wallShape)));
  const lines: number[][] = [];
  let used = 0;
  widths.forEach((w, i) => {
    const row = Math.min(rows - 1, Math.floor(((used + w / 2) / total) * rows));
    (lines[row] ??= []).push(i);
    used += w + g;
  });
  const slots: Slot[] = new Array(widths.length);
  let reach = 1;
  const full = lines.filter(Boolean);
  full.forEach((line, row) => {
    const width = line.reduce((a, i) => a + widths[i]! + g, -g);
    reach = Math.max(reach, width / 2);
    let x = -width / 2;
    for (const i of line) {
      const w = widths[i]!;
      slots[i] = { c: [x + w / 2, ((full.length - 1) / 2 - row) * (1 + g), 0], x: [1, 0, 0], y: [0, 1, 0] };
      x += w + g;
    }
  });
  return { closed: false, radius: reach, half: (full.length * (1 + g)) / 2, slots };
}

/** Like the seeds of a sunflower: evenly apart, however many there are. */
function layoutSea(widths: readonly number[]): Layout {
  const slots = widths.map((_, i): Slot => {
    const r = LAYOUT.seaSpread * Math.sqrt(i + 0.3), a = i * 2.39996;
    const turn = Math.sin(i * 12.9898) * 0.45;
    return { c: [Math.sin(a) * r, 0, Math.cos(a) * r], x: [Math.cos(turn), 0, -Math.sin(turn)], y: [0, 1, 0] };
  });
  return { closed: false, radius: LAYOUT.seaSpread * Math.sqrt(widths.length), half: 0.5, slots };
}

/* ----------------------------------------------------------- the globe */

const TAU = Math.PI * 2;
interface Place { lon: number; lat: number }

interface Rings {
  shape: "sphere" | "ring";
  /** In work heights. */
  radius: number;
  places: Place[];
}

/**
 * Where each work goes, in the order given, and how big that makes the whole:
 * a sphere, or a single ring when there are too few to look like one. The
 * works go round in order.
 */
function layoutRings(widths: readonly number[]): Rings {
  return widths.length > LAYOUT.ringMax ? layoutSphere(widths) : layoutRing(widths);
}

/** One ring, as tight as its works allow. */
function layoutRing(widths: readonly number[]): Rings {
  // A flat work on a ring takes up the angle its two edges are seen at from the middle.
  const spans = (r: number) => widths.map((w) => 2 * Math.atan(w / 2 / r) + LAYOUT.ringGap / r);
  const total = (r: number) => spans(r).reduce((a, b) => a + b, 0);
  let radius: number = LAYOUT.ringMinRadius;
  while (total(radius) > 2 * Math.PI) radius *= 1.01;

  const spare = (2 * Math.PI - total(radius)) / (widths.length || 1);
  let at = 0;
  const places = spans(radius).map((span, i): Place => {
    const half = (span + spare) / 2;
    if (i) at += half;
    const lon = at;
    at += half;
    return { lon, lat: 0 };
  });
  return { shape: "ring", radius, places };
}

/**
 * The smallest sphere whose rings of latitude hold all the works. The rings are
 * spread evenly from one open end to the other, as many as there is height for,
 * so the outermost always end at `edge`. As far as their widths allow, the
 * first works in the order are nearest the equator.
 */
function layoutSphere(widths: readonly number[]): Rings {
  const g = LAYOUT.gap;
  const byWidth = widths.map((_, i) => i).sort((a, b) => widths[b]! - widths[a]! || a - b);

  // No smaller than the works' own area, which saves trying.
  const area = widths.reduce((sum, w) => sum + w, 0);
  for (let radius = Math.max(0.9, Math.sqrt(area / (4 * Math.PI * Math.sin(LAYOUT.edge)))); ; radius *= 1.01) {
    // Half the height of a work, as an angle, and the outermost ring's latitude.
    const half = Math.atan(0.5 / radius), last = LAYOUT.edge - half;
    const n = 1 + Math.max(0, Math.floor((2 * last) / (2 * half + g / radius)));
    const rings = Array.from({ length: n }, (_, i) => {
      const lat = n > 1 ? last - (2 * last * i) / (n - 1) : 0;
      // Works are flat and upright, so a ring is tightest along their poleward edge.
      const room = 2 * Math.PI * Math.max(0, radius * Math.cos(lat) - 0.5 * Math.sin(Math.abs(lat)));
      return { lat, room, used: 0, items: [] as number[] };
    }).sort((a, b) => Math.abs(a.lat) - Math.abs(b.lat));

    // Widest first, each to the ring with most of its room free: even gaps all over.
    const fits = byWidth.every((i) => {
      const need = widths[i]! + g;
      let best: (typeof rings)[number] | null = null, most = 0;
      for (const r of rings) {
        const free = (r.room - r.used - need) / (r.room || 1);
        if (r.room - r.used >= need && (!best || free > most + 1e-9)) { best = r; most = free; }
      }
      if (!best) return false;
      best.used += need;
      best.items.push(i);
      return true;
    });
    if (!fits) continue;

    // Then bring the earlier works in towards the equator, trading places with
    // later ones wherever that keeps both rings about as full as the rest.
    const full = rings.reduce((s, r) => s + r.used, 0) / rings.reduce((s, r) => s + r.room, 0);
    const even = (r: (typeof rings)[number], more: number) => {
      const off = Math.abs((r.used + more) / r.room - full);
      return r.used + more <= r.room && (off <= 0.03 || off <= Math.abs(r.used / r.room - full));
    };
    for (let pass = 0, moved = true; moved && pass < 8; pass++) {
      moved = false;
      for (let a = 0; a < rings.length; a++) for (let b = a + 1; b < rings.length; b++) {
        const inner = rings[a]!, outer = rings[b]!;
        if (Math.abs(Math.abs(inner.lat) - Math.abs(outer.lat)) < 1e-6) continue;
        for (let x = 0; x < inner.items.length; x++) for (let y = 0; y < outer.items.length; y++) {
          const late = inner.items[x]!, early = outer.items[y]!;
          const d = widths[early]! - widths[late]!;
          if (early > late || !even(inner, d) || !even(outer, -d)) continue;
          inner.items[x] = early; outer.items[y] = late;
          inner.used += d; outer.used -= d;
          moved = true;
        }
      }
    }

    const places: Place[] = new Array(widths.length);
    rings.forEach((r, ri) => {
      r.items.sort((a, b) => a - b);
      const spare = (r.room - r.used) / (r.items.length || 1);
      // Each ring starts somewhere else, so the gaps never line up in a seam.
      let at = ri * 2.4;
      r.items.forEach((i, k) => {
        const half = ((widths[i]! + g + spare) / r.room) * Math.PI;
        if (ri || k) at += half;
        places[i] = { lat: r.lat, lon: at };
        at += half;
      });
    });
    return { shape: "sphere", radius, places };
  }
}
