/**
 * The sphere: every work laid on a globe you turn with the pointer.
 *
 * The works sit in rings of latitude, like the tiles of a mirror ball: all
 * the same height, upright, never overlapping. The globe is as big as its
 * works need — more works, bigger globe — but the camera backs away to match,
 * so it always fills the same part of the screen; zooming in goes closer, and
 * a bigger globe can be zoomed further, down to the same size of work. Its
 * shape never changes: the rings always reach the same latitude, north and
 * south, and past it the globe is open, so no work is ever alone on a pole.
 *
 * With too few works for a sphere (a filter, say) they stand in one ring
 * instead. Filtering or sorting moves every work to its new place.
 *
 * Opening a work dives in: the globe turns to it, the others open out past
 * the camera and dim, and the work itself flies off the surface to where the
 * lightbox shows it. Closing plays the same thing backwards.
 *
 * The works are painted on one WebGL canvas (sphere-paint.ts) and the tiles
 * themselves stay in the page unseen, for the keyboard and screen readers.
 * Without WebGL the tiles are moved instead: each gets one complete matrix,
 * perspective included, so nothing needs `preserve-3d`, and z-index says what
 * is in front.
 */

import { reportWorks } from "@/lib/intro";
import { floatHeight, velocity, type FloatItem, type Sample } from "./float";
import { SpherePainter, type Paint, type Vec } from "./sphere-paint";

/* ------------------------------------------------------------- tunables */

export const SPHERE = {
  /** The globe's radius on screen at zoom 1, as a share of the width / of the height under the menu. */
  fitW: 0.46,
  fitH: 0.45,
  /** Least space between works, in work heights. */
  gap: 0.13,
  /** The latitude the works reach, north and south, radians; past it the globe is open. */
  edge: 1.02,
  /** Widest a work gets, in work heights; a wider one is drawn lower instead. */
  maxAspect: 1.7,
  /** Camera distance, in radii. Lower = more dramatic perspective. */
  distance: 3.2,
  /** How visible the far side is through the gaps. */
  backOpacity: 0.16,
  /** Turning on its own when left alone, radians/s. */
  spin: 0.09,
  /** Friction on a throw, per second. */
  friction: 1.9,
  /** Fastest a throw can spin it, radians/s. */
  maxThrow: 9,
  /** How near a pole can be tipped to the front, radians. */
  maxPitch: 1.45,
  /** Tipped this much to begin with, radians. */
  tilt: 0.18,

  /** This many works or fewer make a ring instead of a sphere. */
  ringMax: 12,
  /** Radius of the smallest ring, and the space between its works, in work heights. */
  ringMinRadius: 0.95,
  ringGap: 0.2,
  /** The most of the screen a ring takes: its width, its height, and the height of the work at the front. */
  ringW: 0.86,
  ringH: 0.86,
  ringWork: 0.52,
  /** Seen a little from above, and never from so high that the works are edge-on. */
  ringTilt: -0.2,
  ringMaxPitch: 0.85,
  ringBackOpacity: 0.3,

  minZoom: 0.6,
  /** At full zoom a work is this share of the screen's height. */
  closest: 0.62,
  /** Pointer travel, px, past which a press is a turn and not a click. */
  tapSlop: 6,
  /** ms: a work's flight to the lightbox, and back. */
  dive: 1100,
  /** ms: the works moving into place, and how much later than the first the last one sets off. */
  gather: 1000,
  stagger: 350,
  /** While a work is open: how far the others open out, and how visible they stay. */
  spread: 2.3,
  openOpacity: 0.07,
} as const;

/* ---------------------------------------------------------------- types */

export interface ScreenRect { left: number; top: number; width: number; height: number }

/** A tile in space, px from the globe's centre: its two edges (per CSS px) and its middle. */
interface Pose { x: Vec; y: Vec; c: Vec }

interface Tile {
  key: string;
  el: HTMLElement;
  /** CSS size, px. */
  w: number;
  h: number;
  /** Size on the globe over CSS size, for a work drawn lower because it is wide. */
  shrink: number;
  lon: number;
  lat: number;
  /** Where it flies in from, how visible it was there, and when it sets off, while the works gather. */
  from: Pose | null;
  fromAlpha: number;
  delay: number;
  /** Last values written, to skip the writes that change nothing. */
  z: number;
  front: boolean | null;
  /** How softened it is by the pointer over it, 0 to 1. */
  soft: number;
  video: HTMLVideoElement | null;
}

interface Slot { lon: number; lat: number }

/* --------------------------------------------------------------- layout */

export interface Layout {
  shape: "sphere" | "ring";
  /** In work heights. */
  radius: number;
  slots: Slot[];
}

/**
 * Where each work goes, in the order given, and how big that makes the whole:
 * a sphere, or a single ring when there are too few to look like one. The
 * works go round in order. Exported for its own sake: it is pure.
 */
export function layoutWorks(widths: readonly number[]): Layout {
  return widths.length > SPHERE.ringMax ? layoutSphere(widths) : layoutRing(widths);
}

/** One ring, as tight as its works allow. */
function layoutRing(widths: readonly number[]): Layout {
  // A flat work on a ring takes up the angle its two edges are seen at from the middle.
  const spans = (r: number) => widths.map((w) => 2 * Math.atan(w / 2 / r) + SPHERE.ringGap / r);
  const total = (r: number) => spans(r).reduce((a, b) => a + b, 0);
  let radius: number = SPHERE.ringMinRadius;
  while (total(radius) > 2 * Math.PI) radius *= 1.01;

  const spare = (2 * Math.PI - total(radius)) / (widths.length || 1);
  let at = 0;
  const slots = spans(radius).map((span, i): Slot => {
    const half = (span + spare) / 2;
    if (i) at += half;
    const lon = at;
    at += half;
    return { lon, lat: 0 };
  });
  return { shape: "ring", radius, slots };
}

/**
 * The smallest sphere whose rings of latitude hold all the works. The rings are
 * spread evenly from one open end to the other, as many as there is height for,
 * so the outermost always end at `edge`. As far as their widths allow, the
 * first works in the order are nearest the equator.
 */
function layoutSphere(widths: readonly number[]): Layout {
  const g = SPHERE.gap;
  const byWidth = widths.map((_, i) => i).sort((a, b) => widths[b]! - widths[a]! || a - b);

  // No smaller than the works' own area, which saves trying.
  const area = widths.reduce((sum, w) => sum + w, 0);
  for (let radius = Math.max(0.9, Math.sqrt(area / (4 * Math.PI * Math.sin(SPHERE.edge)))); ; radius *= 1.01) {
    // Half the height of a work, as an angle, and the outermost ring's latitude.
    const half = Math.atan(0.5 / radius), last = SPHERE.edge - half;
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

    const slots: Slot[] = new Array(widths.length);
    rings.forEach((r, ri) => {
      r.items.sort((a, b) => a - b);
      const spare = (r.room - r.used) / (r.items.length || 1);
      // Each ring starts somewhere else, so the gaps never line up in a seam.
      let at = ri * 2.4;
      r.items.forEach((i, k) => {
        const half = ((widths[i]! + g + spare) / r.room) * Math.PI;
        if (ri || k) at += half;
        slots[i] = { lat: r.lat, lon: at };
        at += half;
      });
    });
    return { shape: "sphere", radius, slots };
  }
}

/* ----------------------------------------------------------------- math */

const TAU = Math.PI * 2;
/** The same angle, the short way round: within half a turn of 0. */
const near = (a: number) => a - TAU * Math.round(a / TAU);
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixVec = (a: Vec, b: Vec, k: number): Vec => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
/** Starts and stops with no jolt: neither its speed nor its push ever jumps. */
const easeInOut = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);

/* ---------------------------------------------------------------- field */

export class SphereField {
  private tiles: Tile[] = [];
  private byKey = new Map<string, Tile>();
  /** Works a filter has just taken out, on their way to nothing. */
  private leaving: Tile[] = [];
  private shape: Layout["shape"] = "sphere";
  /** The globe's radius, in work heights. */
  private radius = 1;
  /** Farthest any corner is from the centre, in work heights. */
  private reach = 1;
  private baseH = 1;
  /** The screen: the globe's middle, and px per work height at zoom 1. */
  private view = { cx: 0, cy: 0, w: 1, h: 1, unit: 1, maxZoom: 3 };

  private yaw = 0;
  private pitch: number = SPHERE.tilt;
  private vYaw = 0;
  private vPitch = 0;
  private zoom = 1;
  private zoomTo = 1;
  /** An orientation it is turning to by itself. */
  private aim: { yaw: number; pitch: number } | null = null;
  /** Where the mouse is, and the work under it. */
  private mouse: { x: number; y: number } | null = null;
  private hovered: Tile | null = null;
  private focused = "";

  /** ms since the works began to gather; null once they all have. */
  private gathering: number | null = null;

  /** The work out of the globe: `t` is 0 on the surface, 1 in the lightbox. */
  private out: {
    tile: Tile; pose: Pose; alpha: number; alphaTo: number;
    t: number; t0: number; to: 0 | 1; clock: number; done?: () => void;
    /** The globe turns to the work in step with the flight. */
    turn: { yaw: number; pitch: number; dYaw: number; dPitch: number } | null;
  } | null = null;

  private pointers = new Map<number, Sample>();
  private press: { samples: Sample[]; sx: number; sy: number; tile: Tile | null; moved: boolean; pinch: number } | null = null;

  private frame = 0;
  private last = 0;
  /** Seconds a work alone has been swaying. */
  private sway = 0;
  private revealed = false;
  private live = false;
  private reduce: boolean;
  private painter: SpherePainter;
  /** A picture is still to come. */
  private waiting = false;
  private ink: Vec = [1, 1, 1];

  constructor(
    private stage: HTMLElement,
    private world: HTMLElement,
    private onTap: (key: string) => void,
    /** The work under the pointer changed; null for none. */
    private onHover: (el: HTMLElement | null) => void,
  ) {
    this.painter = new SpherePainter(() => { if (this.live) { this.showCanvas(); this.render(); this.start(); } }, reportWorks);
    this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    stage.addEventListener("pointerdown", this.onDown);
    stage.addEventListener("wheel", this.onWheel, { passive: false });
    stage.addEventListener("pointerleave", this.onLeave);
    stage.addEventListener("focusin", this.onFocus);
    stage.addEventListener("focusout", this.onBlur);
    document.addEventListener("keydown", this.onKey);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    window.addEventListener("resize", this.onResize);
  }

  destroy() {
    this.park();
    this.stage.removeEventListener("pointerdown", this.onDown);
    this.stage.removeEventListener("wheel", this.onWheel);
    this.painter.destroy();
    this.stage.removeEventListener("pointerleave", this.onLeave);
    this.stage.removeEventListener("focusin", this.onFocus);
    this.stage.removeEventListener("focusout", this.onBlur);
    document.removeEventListener("keydown", this.onKey);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    window.removeEventListener("resize", this.onResize);
  }

  /** Get the works' pictures ready before the view is ever chosen. */
  warm(els: ReadonlyMap<string, HTMLElement>) { this.painter.load(els); }

  /** Whether the works are painted, and the tiles themselves out of sight. */
  get painted() { return this.live && this.painter.ok; }

  private showCanvas() {
    const on = this.painted;
    this.stage.classList.toggle("is-painted", on);
    if (on && !this.painter.canvas.isConnected) this.stage.append(this.painter.canvas);
    // Whichever way they were drawn until now, start the tiles clean.
    for (const t of [...this.tiles, ...this.leaving]) { this.release(t); t.z = NaN; t.front = null; }
  }

  /**
   * Build the globe out of these works, in their order. `from` is where each
   * one flies in from: places on the screen, or, with "here", wherever it is on
   * the globe already; works that are new come up in place, and the ones no
   * longer wanted sink away.
   */
  place(items: readonly FloatItem[], from: ReadonlyMap<string, ScreenRect> | "here" | null) {
    const keep = new Set(items.map((it) => it.key));
    const moving = from === "here" && this.live && !this.reduce;
    const wasDist = this.dist;
    const was = new Map(moving ? [
      ...this.tiles.map((t) => [t.key, { tile: t, ...this.drawn(t) }] as const),
      ...this.leaving.map((t) => [t.key, { tile: t, ...this.sinking(t) }] as const),
    ] : []);
    for (const t of [...this.tiles, ...this.leaving]) if (!keep.has(t.key)) this.release(t);

    this.baseH = floatHeight(window.innerWidth, window.innerHeight);
    this.world.style.setProperty("--float-h", `${this.baseH}px`);

    const widths = items.map((it) => Math.min(it.aspect, SPHERE.maxAspect));
    const { shape, radius, slots } = layoutWorks(widths);
    this.shape = shape;
    this.radius = radius;
    this.reach = Math.max(radius, ...widths.map((w) => Math.hypot(radius, w / 2, 0.5)));
    this.live = true;
    this.out = null;
    this.aim = null;
    this.vYaw = this.vPitch = 0;
    // The first work to the front, and the whole of it in view.
    this.yaw = -(slots[0]?.lon ?? 0);
    this.pitch = shape === "ring" ? SPHERE.ringTilt : SPHERE.tilt;
    this.zoom = this.zoomTo = 1;
    this.measure();

    // The camera may have moved: rescaling the depths keeps every work looking exactly where it was.
    const k = this.dist / wasDist;
    const deep = (v: Vec): Vec => [v[0], v[1], v[2] * k];
    const carried = (p: Pose): Pose => ({ x: deep(p.x), y: deep(p.y), c: deep(p.c) });
    this.leaving = [...was.values()].filter(({ tile }) => !keep.has(tile.key))
      .map(({ tile, at, alpha }) => ({ ...tile, from: carried(at), fromAlpha: alpha, delay: 0, z: NaN, front: null }));

    this.tiles = items.map((it, i) => {
      const w = this.baseH * it.aspect;
      const at = from && from !== "here" ? from.get(it.key) : undefined;
      const old = was.get(it.key);
      return {
        key: it.key, el: it.el, w, h: this.baseH, shrink: widths[i]! / it.aspect, ...slots[i]!,
        from: at ? this.flat(at, w, this.baseH) : old ? carried(old.at) : null,
        fromAlpha: old ? old.alpha : at ? 1 : 0,
        delay: (i / items.length) * SPHERE.stagger, z: NaN, front: null,
        soft: old?.tile.soft ?? 0, video: it.el.querySelector("video"),
      };
    });
    this.byKey = new Map(this.tiles.map((t) => [t.key, t]));
    this.gathering = moving || (from && from !== "here" && !this.reduce) ? 0 : null;
    this.hovered = null;
    this.painter.load(new Map(items.map((it) => [it.key, it.el])));
    this.showCanvas();
    this.render();
    this.start();
  }

  /** Leave the view: no input, no writes, until `place` is called again. */
  park() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.live = false;
    this.stage.classList.remove("is-painted", "is-over");
    this.painter.canvas.remove();
    this.out = null;
    this.aim = null;
    this.vYaw = this.vPitch = 0;
    this.setHovered(null);
    this.focused = "";
    this.endPress();
    for (const t of [...this.tiles, ...this.leaving]) this.release(t);
    this.tiles = [];
    this.leaving = [];
    this.byKey.clear();
  }

  private release(t: Tile) {
    const s = t.el.style;
    s.transform = s.opacity = s.zIndex = s.pointerEvents = s.willChange = "";
  }

  /** A work as it is drawn now, for the flight to another view. */
  styleOf(key: string): { transform: string; opacity: number; height: number } | null {
    const t = this.byKey.get(key);
    if (!t) return null;
    const { at, alpha } = this.drawn(t);
    return { transform: this.matrix(at, t), opacity: alpha, height: t.h };
  }

  /* ------------------------------------------------- opening a work */

  /** Fly a work to `rect`, where the lightbox draws it. `done` runs as it lands. */
  open(key: string, rect: ScreenRect, done: () => void) {
    const tile = this.byKey.get(key);
    if (!tile) { done(); return; }
    this.endPress();
    this.settle();
    this.vYaw = this.vPitch = 0;
    this.setHovered(null);
    const aim = this.facing(tile);
    this.aim = null;
    const t = this.reduce ? 1 : this.out?.tile === tile ? this.out.t : 0;
    if (this.reduce) { this.yaw = aim.yaw; this.pitch = aim.pitch; }
    this.out = {
      tile, pose: this.flat(rect, tile.w, tile.h), alpha: 1, alphaTo: 1, t, t0: t, to: 1, clock: 0, done,
      turn: { yaw: this.yaw, pitch: this.pitch, dYaw: aim.yaw - this.yaw, dPitch: aim.pitch - this.pitch },
    };
    this.start();
  }

  /** The lightbox shows the work now: ours, underneath it, can go. */
  handOver() {
    if (!this.out || this.out.to !== 1) return;
    this.out.alphaTo = 0;
    this.start();
  }

  /**
   * Fly back onto the globe from `rect`: the work that was opened, or the one
   * the arrows went on to. No rect: turn round from wherever the flight is.
   * `video`: what the lightbox was playing, to carry on from its very frame.
   */
  close(key: string, rect: ScreenRect | null, video?: HTMLVideoElement) {
    const tile = this.byKey.get(key) ?? this.out?.tile;
    if (!tile) return;
    const prev = this.out;
    if (prev?.tile !== tile) {
      // The others are all but invisible: turn the globe behind the scenes.
      const aim = this.facing(tile);
      this.aim = null;
      this.yaw = aim.yaw;
      this.pitch = aim.pitch;
    }
    const pose = rect ? this.flat(rect, tile.w, tile.h) : prev?.pose;
    if (!pose) return;
    const t = this.reduce ? 0 : rect ? 1 : prev?.t ?? 1;
    if (video) this.painter.borrow(key, video);
    this.out = { tile, pose, alpha: 1, alphaTo: 1, t, t0: t, to: 0, clock: 0, turn: null };
    this.render();
    this.start();
  }

  /** The globe turned so that this work faces out, the short way round. */
  private facing(t: Tile) {
    const yaw = this.yaw + ((((-t.lon - this.yaw) % TAU) + TAU * 1.5) % TAU) - Math.PI;
    // A ring keeps its tilt: seen level, its far side would hide behind the near one.
    const pitch = this.shape === "ring" ? SPHERE.ringTilt : clamp(-t.lat, -this.maxPitch, this.maxPitch);
    return { yaw, pitch };
  }

  /* --------------------------------------------------------- geometry */

  private measure() {
    const vw = this.stage.clientWidth, vh = this.stage.clientHeight;
    // The menu is over the stage; the globe sits in what is left under it.
    const menu = parseFloat(getComputedStyle(this.world).getPropertyValue("--gal-menu-h")) * 16 || 0;
    const D = this.far;
    let unit: number, cy = menu / 2 + vh / 2;
    if (this.shape === "ring") {
      const box = this.ringBox();
      unit = Math.min(
        (vw * SPHERE.ringW) / box.w,
        ((vh - menu) * SPHERE.ringH) / (box.bottom - box.top),
        ((vh - menu) * SPHERE.ringWork) / (D / (D - 1)),
      );
      cy -= ((box.top + box.bottom) / 2) * unit;
    } else {
      // A sphere's outline is a little wider than its radius in perspective.
      const fit = Math.min(vw * SPHERE.fitW, (vh - menu) * SPHERE.fitH);
      unit = (fit / this.reach) * (Math.sqrt(D * D - 1) / D);
    }
    this.view = {
      cx: vw / 2, cy, w: vw, h: vh, unit,
      // Nearest the camera a work is drawn D / (D - 1) bigger than on the axis.
      maxZoom: Math.max(2, (vh * SPHERE.closest) / ((unit * D) / (D - 1))),
    };
    this.zoomTo = clamp(this.zoomTo, SPHERE.minZoom, this.view.maxZoom);
    this.painter.resize(vw, vh);
  }

  /** What a ring takes up on the screen at its first tilt, px at one px per work height. */
  private ringBox() {
    const D = this.far * this.radius, s = Math.sin(SPHERE.ringTilt), c = Math.cos(SPHERE.ringTilt);
    let w = 0, top = 0, bottom = 0;
    for (let a = 0; a < Math.PI * 2; a += 0.1) {
      for (const y of [-0.5, 0.5]) {
        const z = this.reach * Math.cos(a), near = 1 / (1 - (y * s + z * c) / D);
        w = Math.max(w, 2 * this.reach * Math.sin(a) * near);
        top = Math.min(top, (y * c - z * s) * near);
        bottom = Math.max(bottom, (y * c - z * s) * near);
      }
    }
    return { w, top, bottom };
  }

  /** From the camera to the middle, in radii: further from a small ring, whose works are big beside it. */
  private get far() {
    return this.shape === "ring" ? (SPHERE.distance * this.reach) / this.radius : SPHERE.distance;
  }

  private get maxPitch() { return this.shape === "ring" ? SPHERE.ringMaxPitch : SPHERE.maxPitch; }

  /** A flat rect on the screen as a pose. */
  private flat(r: ScreenRect, w: number, h: number): Pose {
    return {
      x: [r.width / w, 0, 0],
      y: [0, r.height / h, 0],
      c: [r.left + r.width / 2 - this.view.cx, r.top + r.height / 2 - this.view.cy, 0],
    };
  }

  /** A work on the surface: turned to its longitude and latitude, then with the globe. */
  private onGlobe(t: Tile, spread: number): { pose: Pose; nz: number } {
    const a = t.lon + this.yaw;
    const sa = Math.sin(a), ca = Math.cos(a);
    const sl = Math.sin(t.lat), cl = Math.cos(t.lat);
    const sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const tip = (x: number, y: number, z: number): Vec => [x, y * cp - z * sp, y * sp + z * cp];
    const n = tip(sa * cl, -sl, ca * cl);
    const u = this.view.unit * this.zoom;
    const s = (u * t.shrink) / this.baseH * (1 + (spread - 1) * 0.25);
    const r = u * this.radius * spread;
    const scale = (v: Vec, k: number): Vec => [v[0] * k, v[1] * k, v[2] * k];
    return {
      pose: { x: scale(tip(ca, 0, -sa), s), y: scale(tip(sa * sl, cl, ca * sl), s), c: scale(n, r) },
      nz: n[2],
    };
  }

  /** From the camera to the globe's centre, px. */
  private get dist() { return this.view.unit * this.zoom * this.radius * this.far; }

  private corner(p: Pose, t: Tile): Vec {
    const at = (i: 0 | 1 | 2) => p.c[i] - (p.x[i] * t.w) / 2 - (p.y[i] * t.h) / 2;
    return [at(0), at(1), at(2)];
  }

  private matrix(p: Pose, t: Tile): string {
    const D = this.dist;
    const { cx, cy } = this.view;
    const o = this.corner(p, t);
    const col = (v: Vec, w0: number) => {
      const w = w0 - v[2] / D;
      return `${(v[0] + cx * w).toFixed(5)},${(v[1] + cy * w).toFixed(5)},${v[2].toFixed(5)},${w.toFixed(8)}`;
    };
    return `matrix3d(${col(p.x, 0)},${col(p.y, 0)},0,0,1,0,${col(o, 1)})`;
  }

  /* ------------------------------------------------------------- loop */

  private start() {
    if (this.frame || !this.live) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (!dt || this.covered()) return;
    this.step(dt);
    this.render();
    // A work is open and everything has settled: nothing moves until it closes.
    const o = this.out;
    if (o && o.to === 1 && o.t === 1 && o.alpha === o.alphaTo && !this.waiting) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  };

  /**
   * Whether the intro (components/loader.tsx) still hides the page. Nothing is
   * drawn under it, so the drawing has the machine to itself; the globe sets off
   * as the black clears, with its pictures loaded meanwhile.
   */
  private covered() {
    if (this.revealed) return false;
    const intro = document.getElementById("intro-loader");
    this.revealed = !intro || intro.hasAttribute("data-leaving");
    return !this.revealed;
  }

  /** Everyone is where they were going. */
  private settle() {
    this.gathering = null;
    for (const t of this.leaving) this.release(t);
    this.leaving = [];
  }

  private step(dt: number) {
    const F = SPHERE;

    if (this.gathering !== null) {
      this.gathering += dt * 1000;
      if (this.gathering >= F.gather + F.stagger) this.settle();
    }

    const o = this.out;
    if (o) {
      if (o.t !== o.to) {
        o.clock += dt * 1000;
        const k = Math.min(1, o.clock / F.dive);
        o.t = k === 1 ? o.to : mix(o.t0, o.to, easeInOut(k));
      }
      o.alpha += (o.alphaTo - o.alpha) * (1 - Math.exp(-14 * dt));
      if (Math.abs(o.alphaTo - o.alpha) < 0.01) o.alpha = o.alphaTo;
      if (o.turn) {
        const { yaw, pitch, dYaw, dPitch } = o.turn;
        const k = o.t0 === 1 ? 1 : (o.t - o.t0) / (1 - o.t0);
        this.yaw = yaw + dYaw * k;
        this.pitch = pitch + dPitch * k;
      }
      if (o.t === o.to) {
        const done = o.done;
        o.done = undefined;
        if (o.to === 0) this.out = null;
        done?.();
      }
    }

    this.look(dt);

    const dz = Math.log(this.zoomTo / this.zoom);
    this.zoom = Math.abs(dz) < 0.0005 ? this.zoomTo : this.zoom * Math.exp(dz * (1 - Math.exp(-11 * dt)));

    if (this.aim) {
      const k = this.reduce ? 1 : 1 - Math.exp(-6 * dt);
      this.yaw += (this.aim.yaw - this.yaw) * k;
      this.pitch += (this.aim.pitch - this.pitch) * k;
      if (Math.abs(this.aim.yaw - this.yaw) + Math.abs(this.aim.pitch - this.pitch) < 0.0005) {
        this.yaw = this.aim.yaw;
        this.pitch = this.aim.pitch;
        this.aim = null;
      }
    } else if (!this.press && !this.out) {
      // Left alone it turns slowly, and holds still under a pointer about to click.
      // One on its own would spend half its time with its back turned: it sways instead.
      const alone = this.tiles.length === 1;
      if (alone) this.sway += dt;
      const rest = this.reduce || this.hovered ? 0
        : alone ? 1.2 * (0.4 * Math.sin(this.sway * 0.6) - near(this.yaw + this.tiles[0]!.lon))
        : F.spin;
      const k = 1 - Math.exp(-F.friction * dt);
      this.vYaw += (rest - this.vYaw) * k;
      this.vPitch -= this.vPitch * k;
      this.yaw += this.vYaw * dt;
      this.pitch = clamp(this.pitch + this.vPitch * dt, -this.maxPitch, this.maxPitch);
    }
  }

  /** Where a work is now, how visible, and how far round to the front. */
  private drawn(tile: Tile): { at: Pose; alpha: number; depth: number; front: boolean } {
    const F = SPHERE, o = this.out, t = o?.t ?? 0;
    const mine = o?.tile === tile;
    const { pose, nz } = this.onGlobe(tile, mine ? 1 : 1 + (F.spread - 1) * t);
    // Edge-on to the camera it is already as faint as the far side, so its turning over never shows.
    const facing = nz - 1 / this.far;
    let alpha = mix(this.shape === "ring" ? F.ringBackOpacity : F.backOpacity, 1, smooth(0, 0.3, facing));
    let at = pose;
    if (mine) {
      at = this.blend(pose, o!.pose, t);
      alpha = mix(alpha, 1, Math.min(1, t * 4)) * o!.alpha;
    } else {
      alpha *= mix(1, F.openOpacity, Math.min(1, t * 1.25));
      if (this.gathering !== null) {
        const k = easeInOut(clamp((this.gathering - tile.delay) / F.gather, 0, 1));
        at = tile.from ? this.blend(tile.from, pose, k) : this.sized(pose, mix(0.6, 1, k));
        // A new one waits for the others to make room.
        alpha = tile.from ? mix(tile.fromAlpha, alpha, k) : alpha * smooth(0.4, 1, k);
      }
    }
    return { at, alpha, depth: mine ? 9 : nz, front: !o && facing > 0 };
  }

  /** The same for a work on its way out. */
  private sinking(tile: Tile): ReturnType<SphereField["drawn"]> {
    const k = smooth(0, 0.45 * SPHERE.gather, this.gathering ?? Infinity);
    return { at: this.sized(tile.from!, 1 - 0.4 * k), alpha: tile.fromAlpha * (1 - k), depth: -2, front: false };
  }

  private render() {
    if (!this.live) return;
    const all = this.tiles.map((tile) => ({ tile, ...this.drawn(tile) }));
    // The ones a filter took out shrink away behind the rest.
    for (const tile of this.leaving) all.push({ tile, ...this.sinking(tile) });

    if (this.painter.ok) {
      all.sort((a, b) => a.depth - b.depth);
      const list = all.map(({ tile, at, alpha }): Paint => ({
        key: tile.key, x: at.x, y: at.y, o: this.corner(at, tile), w: tile.w, h: tile.h,
        alpha, soft: tile.soft, ring: tile.key === this.focused, dot: !!tile.el.querySelector(".shop-dot"),
      }));
      this.waiting = this.painter.draw(list, this.view, this.dist, this.ink);
      // Only the videos on this side play, and none while a work is open over them.
      for (const { tile, alpha } of all) {
        const v = tile.video;
        if (!v) continue;
        const on = !this.out && !this.reduce && alpha > 0.3;
        if (on && v.paused) void v.play().catch(() => undefined);
        else if (!on && !v.paused) v.pause();
      }
      return;
    }

    for (const { tile, at, alpha, depth, front } of all) {
      const s = tile.el.style;
      s.transform = this.matrix(at, tile);
      s.opacity = alpha.toFixed(3);
      const z = Math.round(depth * 1000) + 1000;
      if (z !== tile.z) { tile.z = z; s.zIndex = String(z); }
      // Works facing away take no clicks; the browser would find their backs.
      if (front !== tile.front) { tile.front = front; s.pointerEvents = front ? "" : "none"; }
    }
  }

  /** The same place, bigger or smaller. */
  private sized(p: Pose, k: number): Pose {
    const by = (v: Vec): Vec => [v[0] * k, v[1] * k, v[2] * k];
    return { x: by(p.x), y: by(p.y), c: p.c };
  }

  private blend(a: Pose, b: Pose, k: number): Pose {
    return { x: mixVec(a.x, b.x, k), y: mixVec(a.y, b.y, k), c: mixVec(a.c, b.c, k) };
  }

  /* ----------------------------------------------------------- input */

  /**
   * The nearest work at a point of the stage: the line from the camera
   * through that point, against each work's own plane.
   */
  at(clientX: number, clientY: number): Tile | null {
    const D = this.dist, x = clientX - this.view.cx, y = clientY - this.view.cy;
    let best: Tile | null = null, depth = -Infinity;
    for (const t of this.tiles) {
      const d = this.drawn(t);
      if (!d.front || d.depth <= depth) continue;
      const { x: X, y: Y } = d.at, O = this.corner(d.at, t);
      // O + a X + b Y = camera + s (point - camera)
      const r: Vec = [x, y, -D], q: Vec = [-O[0], -O[1], D - O[2]];
      const n = cross(X, Y), det = -dot(r, n);
      if (Math.abs(det) < 1e-9) continue;
      const s = dot(q, n) / det;
      const p: Vec = [q[0] + s * r[0], q[1] + s * r[1], q[2] + s * r[2]];
      const a = dot(p, X) / dot(X, X), b = dot(p, Y) / dot(Y, Y);
      if (s > 0 && a >= 0 && a <= t.w && b >= 0 && b <= t.h) { best = t; depth = d.depth; }
    }
    return best;
  }

  /** What the mouse is over, as the globe turns under it, and the softening that goes with it. */
  private look(dt: number) {
    if (this.mouse && !this.press && !this.out) this.setHovered(this.at(this.mouse.x, this.mouse.y));
    const k = 1 - Math.exp(-7 * dt);
    for (const t of this.tiles) {
      const to = t === this.hovered && !this.press && !this.out ? 1 : 0;
      t.soft = Math.abs(to - t.soft) < 0.01 ? to : t.soft + (to - t.soft) * k;
    }
  }

  private setHovered(t: Tile | null) {
    if (t === this.hovered) return;
    this.hovered = t;
    this.stage.classList.toggle("is-over", !!t);
    this.onHover(t?.el ?? null);
  }

  /** Radians per px dragged, so the surface stays under the pointer. */
  private grip() {
    const D = this.far;
    return (D - 1) / D / (this.view.unit * this.zoom * this.radius);
  }

  private zoomBy(k: number) {
    this.zoomTo = clamp(this.zoomTo * k, SPHERE.minZoom, this.view.maxZoom);
  }

  private tileAt(target: EventTarget | null): Tile | null {
    const el = (target as Element | null)?.closest<HTMLElement>("[data-slug]");
    return (el && this.byKey.get(el.dataset.slug!)) ?? null;
  }

  /** Distance between the two fingers of a pinch. */
  private span() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  private onDown = (e: PointerEvent) => {
    if (!this.live || this.out || this.pointers.size >= 2 || (e.pointerType === "mouse" && e.button !== 0)) return;
    const s = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    this.pointers.set(e.pointerId, s);
    this.aim = null;
    this.vYaw = this.vPitch = 0;
    if (this.press) {
      this.press.pinch = this.span();
      this.press.moved = true;
    } else {
      this.press = { samples: [s], sx: s.x, sy: s.y, tile: this.at(s.x, s.y), moved: false, pinch: 0 };
    }
    // Stop the browser starting its own image drag or text selection.
    e.preventDefault();
  };

  private onMove = (e: PointerEvent) => {
    if (!this.live) return;
    if (e.pointerType === "mouse") {
      const inside = this.stage.contains(e.target as Node | null);
      this.mouse = inside ? { x: e.clientX, y: e.clientY } : null;
      if (!inside) this.setHovered(null);
    }
    const p = this.press, was = this.pointers.get(e.pointerId);
    if (!p || !was) return;
    const s = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    this.pointers.set(e.pointerId, s);

    if (this.pointers.size === 2) {
      const d = this.span();
      if (p.pinch && d) this.zoomBy(d / p.pinch);
      p.pinch = d;
    } else {
      p.samples.push(s);
      if (p.samples.length > 8) p.samples.shift();
      if (!p.moved) {
        if (Math.hypot(s.x - p.sx, s.y - p.sy) < SPHERE.tapSlop) return;
        p.moved = true;
      }
      this.stage.classList.add("is-panning");
    }
    // Two fingers turn it too, each its half.
    const k = this.grip() / this.pointers.size;
    this.yaw += (s.x - was.x) * k;
    this.pitch = clamp(this.pitch - (s.y - was.y) * k, -this.maxPitch, this.maxPitch);
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || !this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size) {
      // One finger of a pinch lifted: the other goes on turning.
      p.pinch = 0;
      p.samples = [];
      return;
    }
    this.endPress();
    if (!p.moved) {
      // Not while the works are changing places: it would open whatever was passing.
      if (p.tile && e.type === "pointerup" && this.gathering === null) this.onTap(p.tile.key);
      return;
    }
    const v = velocity(p.samples, e.timeStamp);
    const k = this.grip();
    this.vYaw = clamp(v.x * k, -SPHERE.maxThrow, SPHERE.maxThrow);
    this.vPitch = clamp(-v.y * k, -SPHERE.maxThrow, SPHERE.maxThrow);
  };

  private endPress() {
    this.press = null;
    this.pointers.clear();
    this.stage.classList.remove("is-panning");
  }

  private onLeave = () => { this.mouse = null; this.setHovered(null); };

  private onWheel = (e: WheelEvent) => {
    if (!this.live) return;
    e.preventDefault();
    if (this.out) return;
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    // A trackpad pinch arrives as a wheel with ctrl held, in much smaller steps.
    const d = clamp(e.deltaY * unit, -120, 120);
    this.zoomBy(Math.exp(-d * (e.ctrlKey ? 0.01 : 0.0022)));
  };

  /** Tabbing through the works turns the globe to each. */
  private onFocus = (e: FocusEvent) => {
    if (!this.live || this.out || this.press) return;
    const t = this.tileAt(e.target);
    if (!t || !t.el.matches(":focus-visible")) return;
    this.aim = this.facing(t);
    this.focused = t.key;
    const c = getComputedStyle(this.stage).color.match(/\d+/g)?.map((v) => Number(v) / 255);
    if (c) this.ink = [c[0]!, c[1]!, c[2]!];
  };
  private onBlur = () => { this.focused = ""; };

  /** Arrows turn it, + and - zoom, 0 goes back to the whole globe. */
  private onKey = (e: KeyboardEvent) => {
    if (!this.live || this.out || e.metaKey || e.ctrlKey || e.altKey) return;
    const turn = (yaw: number, pitch: number) => {
      const from = this.aim ?? { yaw: this.yaw, pitch: this.pitch };
      this.aim = { yaw: from.yaw + yaw, pitch: clamp(from.pitch + pitch, -this.maxPitch, this.maxPitch) };
    };
    if (e.key === "ArrowLeft") turn(0.4, 0);
    else if (e.key === "ArrowRight") turn(-0.4, 0);
    else if (e.key === "ArrowUp") turn(0, -0.3);
    else if (e.key === "ArrowDown") turn(0, 0.3);
    else if (e.key === "+" || e.key === "=") this.zoomBy(1.25);
    else if (e.key === "-") this.zoomBy(0.8);
    else if (e.key === "0") this.zoomTo = 1;
    else return;
    e.preventDefault();
  };

  private onResize = () => {
    if (!this.live) return;
    this.measure();
    this.render();
  };
}
