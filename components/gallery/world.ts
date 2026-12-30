/**
 * The world: frank's lattice for a ground, without end, and the works on a
 * globe above it. You are somewhere in it and can go anywhere.
 *
 * Moving: W A S D and the arrows, Q and E for down and up, Shift for faster;
 * drag to look round; the wheel or a pinch goes towards what is under the
 * pointer. Dragging a work turns the globe instead, and throws it. Walking
 * puts you on the lattice, riding its waves; Space jumps.
 *
 * You are a figure (body.ts) seen from behind, or, with V, look through its
 * eyes. It runs where you point it, turning as it goes, and the camera swings
 * round after it. F, or Space again in the air, and it sits down cross-legged
 * and flies; F again, or going down onto the ground, and it is back on its feet.
 *
 * The ground answers the pointer as in the wavy shader: it rises under it, and
 * a click drops a ripple. A click on a work opens it: the work flies to where
 * the lightbox shows it while the world goes dark, and back on closing.
 *
 * Units are the lattice's own. Everything adjustable is in world-settings.ts
 * and read afresh every frame; what follows is only feel. The tiles stay in the
 * page unseen, for the keyboard and screen readers.
 */

import { reportWorks } from "@/lib/intro";
import { floatHeight, velocity, type FloatItem, type Sample } from "./float";
import { Body, type Figure } from "./body";
import { groundAt, meshAt } from "./ground";
import { LAYOUT, layoutWorks, type Layout, type Slot } from "./layout";
import { WorldPainter, type Eye, type Paint, type Vec } from "./world-paint";
import { START, change, isAsStarted, settings, type Formation } from "./world-settings";

/* ------------------------------------------------------------- tunables */

export const WORLD = {
  /** At home the globe takes this share of the height, and at most this of the width. */
  fitH: 0.62,
  fitW: 0.88,
  /** How quickly you reach your speed, and lose it, per second. */
  grip: 6,
  /** Shift. */
  fast: 4,
  /** Units a notch of the wheel takes you, at a travel speed of 12. */
  wheel: 3,
  /** Turning with the arrow keys, radians/s. */
  turn: 1.5,
  /** Your eyes over the ground. */
  eye: 1.7,
  /** How long the camera waits after you have turned it before it swings round behind you, ms. */
  patience: 900,
  /** Seconds sitting on the ground before lifting off. */
  settle: 0.6,
  /** How close to the ground you can fly. */
  clearance: 0.6,
  /** Friction on a thrown globe, per second, and how soon it is upright again. */
  friction: 1.9,
  upright: 0.9,
  maxThrow: 9,
  /** Pointer travel, px, past which a press is a drag and not a click. */
  tapSlop: 6,
  /** ms: gliding to a place, and the way in from the intro. */
  glide: 1400,
  arrive: 3200,
  /** ms: a work's flight to the lightbox, and back. */
  dive: 1100,
  /**
   * From one open work to the next, through the world: how eagerly the camera
   * goes (it is there in about 7 / `rush` seconds), ms the last work takes to go
   * back to its place, ms until the next one leaves its own and until it lands,
   * the share of the height it has when you stand before it, how far you swing
   * out on the way, as a share of the distance, and how much wider the view gets.
   */
  rush: 5.6,
  homeward: 620,
  wait: 560,
  pickup: 760,
  stand: 0.42,
  swing: 0.3,
  rushWide: 0.3,
  /** ms: the works moving into place, and how much later than the first the last one sets off. */
  gather: 1100,
  stagger: 450,
  /** While a work is open: how far the others open out, how visible they stay, how dark it gets. */
  spread: 2.3,
  openOpacity: 0.07,
  dim: 0.93,
} as const;

/* ---------------------------------------------------------------- types */

export interface ScreenRect { left: number; top: number; width: number; height: number }

/** A work in the world: its middle and its two whole edges, right and up. */
interface Pose { c: Vec; x: Vec; y: Vec }

interface Tile {
  key: string;
  el: HTMLElement;
  /** CSS size, px, and in work heights. */
  w: number;
  h: number;
  wide: number;
  high: number;
  slot: Slot;
  /** Its own direction and moment, for Disorder. */
  stray: Vec;
  /** Where it comes from, how visible it was there, and when it sets off, while the works gather. */
  from: Pose | null;
  fromAlpha: number;
  delay: number;
  /** How softened it is by the pointer over it, 0 to 1. */
  soft: number;
  video: HTMLVideoElement | null;
}

/** A work off its place: where on the screen it goes to or comes from, and how far that way it is. */
interface Away { tile: Tile; rect: ScreenRect; alpha: number; t: number; t0: number; clock: number }

interface Drawn { tile: Tile; at: Pose; alpha: number; near: number; live: boolean }

/** From where to look at the figure: how far round it, the pitch, and the camera's distance. */
const SIDES = {
  back: [0, -0.06, 0], side: [-Math.PI / 2, -0.05, 3.8], front: [Math.PI, -0.05, 3.8], face: [Math.PI, -0.02, 1.1],
} as const;
export type Side = keyof typeof SIDES;
export type Spot = "home" | "top" | "inside" | "below";
/** What can be held down: along the world's axes, or as you are facing. */
export type Push = "x-" | "x+" | "y-" | "y+" | "z-" | "z+" | "ahead" | "back" | "left" | "right" | "down" | "up" | "turnl" | "turnr";

/** Where you are, for the panel. */
export interface Reading {
  x: number; y: number; z: number;
  /** Where the camera is: the same, unless you are seen from behind. */
  eye: Vec;
  heading: number; pitch: number;
  speed: number;
  /** To the globe: how far, and where it is on the screen (behind you: `ahead` false). */
  distance: number;
  marker: { x: number; y: number; ahead: boolean };
  fps: number;
  target: string;
  globe: Vec;
}

/* ----------------------------------------------------------------- math */

const TAU = Math.PI * 2;
const clamp = (v: number, a: number, b: number) => Math.min(b, Math.max(a, v));
const add = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const sub = (a: Vec, b: Vec): Vec => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const times = (a: Vec, k: number): Vec => [a[0] * k, a[1] * k, a[2] * k];
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a: Vec, b: Vec): Vec => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const size = (a: Vec) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec): Vec => times(a, 1 / (size(a) || 1));
const mix = (a: number, b: number, k: number) => a + (b - a) * k;
const mixVec = (a: Vec, b: Vec, k: number): Vec => [mix(a[0], b[0], k), mix(a[1], b[1], k), mix(a[2], b[2], k)];
const blend = (a: Pose, b: Pose, k: number): Pose => ({ c: mixVec(a.c, b.c, k), x: mixVec(a.x, b.x, k), y: mixVec(a.y, b.y, k) });
const smooth = (a: number, b: number, v: number) => { const k = clamp((v - a) / (b - a), 0, 1); return k * k * (3 - 2 * k); };
/** Starts and stops with no jolt: neither its speed nor its push ever jumps. */
const easeInOut = (k: number) => k * k * k * (k * (k * 6 - 15) + 10);
/** The same angle, the short way round: within half a turn of 0. */
const near = (a: number) => a - TAU * Math.round(a / TAU);
/** `v` turned about `axis` (of length 1). */
const turned = (v: Vec, axis: Vec, a: number): Vec =>
  add(add(times(v, Math.cos(a)), cross(axis, v), Math.sin(a)), axis, dot(axis, v) * (1 - Math.cos(a)));
/** 0 to 1, always the same for the same word. */
const chance = (word: string, salt: number) => {
  let h = 2166136261 ^ salt;
  for (let i = 0; i < word.length; i++) h = Math.imul(h ^ word.charCodeAt(i), 16777619);
  h = Math.imul(h ^ (h >>> 15), 2246822507);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
};

const UP: Vec = [0, 1, 0];

const KEYS: Record<string, Push> = {
  KeyW: "ahead", KeyS: "back", KeyA: "left", KeyD: "right", KeyQ: "down", KeyE: "up",
  ArrowUp: "ahead", ArrowDown: "back", ArrowLeft: "turnl", ArrowRight: "turnr",
};

/* ---------------------------------------------------------------- world */

export class World {
  /** Called after every frame, for the panel's instruments. */
  onFrame: (() => void) | null = null;

  private tiles: Tile[] = [];
  private byKey = new Map<string, Tile>();
  /** Works a filter has just taken out, on their way to nothing. */
  private leaving: Tile[] = [];
  private layout: Layout = { closed: true, radius: 1, half: 1, slots: [] };
  private formation: Formation = "globe";
  private items: readonly FloatItem[] = [];
  /** World units per work height. */
  private scale = 1;
  /** What was drawn last, back to front, for finding what is under the pointer. */
  private drawn: Drawn[] = [];

  /** You. */
  private pos: Vec = [0, 9, 24];
  private vel: Vec = [0, 0, 0];
  private yaw = 0;
  private pitch = 0;
  private vYaw = 0;
  private vPitch = 0;
  private grounded = false;
  /** The figure: its feet, which way it faces, and how it holds itself. `pos` stays the camera. */
  private me: Vec = [0, 0, 0];
  private facing = 0;
  private body = new Body(!settings.walk && settings.yogi);
  private figure: Figure | null = null;
  /** `me`, followed softly, and how far out of its head the camera is: 0 is looking through its eyes. */
  private anchor: Vec = [0, 0, 0];
  private back = settings.third ? 1 : 0;
  private reach = 0;
  private walking = settings.walk;
  /** Seconds left sitting before it lifts off. */
  private launch = 0;
  /** Looking at the figure to change it: at its face or all of it, and the camera's distance before and during. */
  private gaze: { face: boolean; was: number; near: number; aim: number } | null = null;
  /** How much higher than usual the camera looks meanwhile, units. */
  private raise = 0;
  /** The camera on its way round you, to look at you from this side. */
  private orbit: [number, number] | null = null;
  /** When you last turned the camera yourself. */
  private looked = 0;
  private held = new Map<string, Push>();
  private shift = false;
  private glide: { from: [Vec, number, number]; to: [Vec, number, number]; clock: number; ms: number } | null = null;
  /** The part of the stage the panel covers, px, and how much of that is taken into account yet. */
  private inset = 0;
  private insetNow = 0;
  /** The same from below: the Body page on a phone. */
  private low = 0;
  private lowNow = 0;

  /** The globe's own axes in the world, and its spin after a throw. */
  private axes: [Vec, Vec, Vec] = [[1, 0, 0], [0, 1, 0], [0, 0, 1]];
  private throwTurn: Vec = [0, 0, 0];

  private time = 0;
  private clock = 0;
  private ripples = new Float32Array(12 * 4);
  private ripple = 0;
  /** The pointer on the ground: where it is going, where it is, how present. */
  private hover = { x: 0, z: 0, tx: 0, tz: 0, on: 0, over: false, seen: false, trail: null as [number, number] | null };

  private mouse: { x: number; y: number } | null = null;
  private hovered: Tile | null = null;
  private focused: Tile | null = null;
  private gathering: number | null = null;

  /** The work out of the world: `t` is 0 in its place, 1 in the lightbox. */
  private out: Away & { alphaTo: number; to: 0 | 1; wait: number; ms: number; done?: () => void } | null = null;
  /** Works on their way home while you travel to the next one. */
  private homing: Away[] = [];
  /**
   * You, on your way to stand before a work, on a spring so that it can change
   * its mind mid-way. `at` and `vel` are along the axes, or round the works
   * (angle, height, distance) when they make a closed shape. `side`: which
   * side of a flat work you are on.
   */
  private trip: { tile: Tile; round: boolean; side: 1 | -1; at: Vec; vel: Vec; look: [number, number]; vLook: [number, number]; rush: number } | null = null;

  private pointers = new Map<number, Sample>();
  private press: { samples: Sample[]; sx: number; sy: number; tile: Tile | null; globe: boolean; moved: boolean; pinch: number } | null = null;

  private frame = 0;
  private last = 0;
  private revealed = false;
  private arrived = false;
  private live = false;
  private reduce: boolean;
  private coarse: boolean;
  private painter: WorldPainter;
  private waiting = false;
  /** Seconds a frame takes, lately, and how much of the screen's sharpness that leaves room for. */
  private pace = 1 / 60;
  private slow = 0;
  private quality = 1;

  constructor(
    private stage: HTMLElement,
    private world: HTMLElement,
    private onTap: (key: string) => void,
    /** The work under the pointer changed; null for none. */
    private onHover: (el: HTMLElement | null) => void,
  ) {
    this.painter = new WorldPainter(() => { if (this.live) { this.showCanvas(); this.start(); } }, reportWorks);
    this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    this.coarse = window.matchMedia("(pointer: coarse)").matches;
    stage.addEventListener("pointerdown", this.onDown);
    stage.addEventListener("wheel", this.onWheel, { passive: false });
    stage.addEventListener("pointerleave", this.onLeave);
    stage.addEventListener("focusin", this.onFocus);
    stage.addEventListener("focusout", this.onBlur);
    document.addEventListener("keydown", this.onKey);
    document.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.letGo);
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
  }

  destroy() {
    this.park();
    this.painter.destroy();
    this.stage.removeEventListener("pointerdown", this.onDown);
    this.stage.removeEventListener("wheel", this.onWheel);
    this.stage.removeEventListener("pointerleave", this.onLeave);
    this.stage.removeEventListener("focusin", this.onFocus);
    this.stage.removeEventListener("focusout", this.onBlur);
    document.removeEventListener("keydown", this.onKey);
    document.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.letGo);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
  }

  /** Whether this browser can show it at all. */
  get ok() { return this.painter.ok; }
  /** Whether it is the view: the tiles themselves are out of sight. */
  get painted() { return this.live; }

  private showCanvas() {
    this.stage.classList.toggle("is-painted", this.live);
    if (this.live && !this.painter.canvas.isConnected) this.stage.append(this.painter.canvas);
  }

  /* --------------------------------------------------------- the works */

  /**
   * Set these works out, in their order. The ones that were there move to
   * their new places, new ones come up, and the ones no longer wanted sink away.
   */
  place(items: readonly FloatItem[]) {
    const moving = this.live && !this.reduce;
    const was = new Map(moving ? this.drawn.map((d) => [d.tile.key, d] as const) : []);
    const keep = new Set(items.map((it) => it.key));

    const h = floatHeight(window.innerWidth, window.innerHeight);
    this.world.style.setProperty("--float-h", `${h}px`);
    this.items = items;
    this.formation = settings.formation;
    const widths = items.map((it) => Math.min(it.aspect, LAYOUT.maxAspect));
    this.layout = layoutWorks(this.formation, widths);
    this.leaving = [...was.values()].filter((d) => !keep.has(d.tile.key))
      .map((d) => ({ ...d.tile, from: d.at, fromAlpha: d.alpha, delay: 0 }));
    this.tiles = items.map((it, i) => {
      const old = was.get(it.key), wide = widths[i]!;
      return {
        key: it.key, el: it.el, w: h * it.aspect, h, wide, high: wide / it.aspect, slot: this.layout.slots[i]!,
        stray: [chance(it.key, 1) * 2 - 1, chance(it.key, 2) * 2 - 1, chance(it.key, 3) * 2 - 1],
        from: old?.at ?? null, fromAlpha: old?.alpha ?? 0, delay: (i / items.length) * WORLD.stagger,
        soft: old?.tile.soft ?? 0, video: it.el.querySelector("video"),
      };
    });
    this.byKey = new Map(this.tiles.map((t) => [t.key, t]));
    this.gathering = moving ? 0 : null;
    this.out = null;
    this.homing = [];
    this.trip = null;
    this.focused = null;
    this.setHovered(null);
    this.painter.load(new Map(items.map((it) => [it.key, it.el])));

    if (!this.live) {
      this.live = true;
      this.right();
      const [at, yaw, pitch] = this.spot("home");
      this.pos = at; this.yaw = yaw; this.pitch = pitch;
      this.carry();
    }
    // The first of them comes round to you.
    if (this.tiles[0]) this.present(this.tiles[0], 1);
    this.showCanvas();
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
    this.homing = [];
    this.trip = null;
    this.glide = null;
    this.setHovered(null);
    this.endPress();
    this.letGo();
    this.tiles = [];
    this.leaving = [];
    this.drawn = [];
    this.byKey.clear();
  }

  /** The globe's axis as set, with no turn left over. */
  private right() {
    const a = (settings.tilt * Math.PI) / 180;
    this.axes = [[Math.cos(a), -Math.sin(a), 0], [Math.sin(a), Math.cos(a), 0], [0, 0, 1]];
  }

  private turnGlobe(axis: Vec, a: number) {
    const [x, y] = this.axes.map((v) => turned(v, axis, a)) as [Vec, Vec, Vec];
    // Kept square: thousands of small turns would let it drift.
    const Y = unit(y), Z = unit(cross(x, Y));
    this.axes = [cross(Y, Z), Y, Z];
  }

  private spun(v: Vec): Vec {
    if (!this.layout.closed) return v;
    const [x, y, z] = this.axes;
    return add(add(times(x, v[0]), y, v[1]), z, v[2]);
  }

  /** The middle of the works. Never so low that they stand in the ground. */
  private middle(): Vec {
    const low = this.formation === "globe" ? -Infinity : settings.amp + 0.6 + this.layout.half * this.scale;
    return [settings.globeX, Math.max(settings.globeY, low), settings.globeZ];
  }

  private moment() {
    const h = this.hover, pointer: Vec = [h.x, h.z, h.on];
    return { time: this.time, clock: this.clock, ripples: this.ripples, pointer, globe: { c: this.middle(), r: Math.max(0.5, settings.radius * settings.explode) } };
  }

  private ground(x: number, z: number) { return groundAt(x, z, settings, this.moment()); }

  /** A work in its place. */
  private inPlace(t: Tile, open: number): { pose: Pose; normal: Vec } {
    const { slot } = t, sea = this.formation === "sea";
    const u = this.scale, s = u * settings.workSize;
    const spread = settings.explode * (sea ? 1 : open);
    let c = add(this.middle(), this.spun(times(slot.c, u * spread)));
    const x = this.spun(slot.x), y = this.spun(slot.y);
    if (sea) c = [c[0], this.ground(c[0], c[2]) + s * 0.5 * t.high * 0.92, c[2]];
    if (settings.disorder > 0) {
      const d = settings.disorder * settings.radius * 2.5, k = this.time * 0.4;
      const [a, b, e] = t.stray;
      c = add(c, [a + 0.25 * Math.sin(k + b * 9), b + 0.25 * Math.sin(k * 1.1 + e * 9), e + 0.25 * Math.sin(k * 0.9 + a * 9)], d);
    }
    return { pose: { c, x: times(x, s * t.wide), y: times(y, s * t.high) }, normal: cross(x, y) };
  }

  private away(tile: Tile): Away | undefined {
    return this.out?.tile === tile ? this.out : this.homing.find((h) => h.tile === tile);
  }

  /** How far the world has made way for an open work, 0 to 1. */
  private opened() { return Math.max(this.out?.t ?? 0, ...this.homing.map((h) => h.t)); }

  /** Where a work is now and how visible. */
  private see(tile: Tile): Drawn {
    const o = this.away(tile), t = this.opened(), mine = !!o;
    const { pose, normal } = this.inPlace(tile, 1 + (WORLD.spread - 1) * (o ? 0 : t));
    const to = sub(this.pos, pose.c), facing = dot(normal, to) / (size(to) || 1);
    // From behind, a picture is turned round: nobody should see it mirrored.
    if (facing < 0) pose.x = times(pose.x, -1);
    // A closed shape shows its far side faintly through the gaps, until you are in it.
    let alpha = 1, front = true;
    if (this.layout.closed) {
      const r = this.layout.radius * this.scale * settings.explode, me = sub(this.pos, this.middle());
      const off = this.formation === "globe" ? size(me) : Math.hypot(me[0], me[2]);
      const within = 1 - smooth(0.9, 1.25, off / r);
      alpha = mix(mix(settings.backs, 1, smooth(0, 0.3, facing)), 1, within);
      front = facing > 0 || within > 0.5;
    }
    let at = pose;
    if (mine) {
      at = blend(pose, this.flat(o.rect, tile), o.t);
      alpha = mix(alpha, 1, Math.min(1, o.t * 4)) * o.alpha;
    } else {
      alpha *= mix(1, WORLD.openOpacity, Math.min(1, t * 1.25));
      if (this.gathering !== null) {
        const k = easeInOut(clamp((this.gathering - tile.delay) / WORLD.gather, 0, 1));
        at = tile.from ? blend(tile.from, pose, k) : { c: pose.c, x: times(pose.x, mix(0.6, 1, k)), y: times(pose.y, mix(0.6, 1, k)) };
        // A new one waits for the others to make room.
        alpha = tile.from ? mix(tile.fromAlpha, alpha, k) : alpha * smooth(0.4, 1, k);
      }
    }
    return { tile, at, alpha, near: o && o.t > 0 ? -1 : size(sub(this.pos, at.c)), live: !this.out && front && alpha > 0.05 };
  }

  /** The same for a work on its way out. */
  private sinking(tile: Tile): Drawn {
    const k = smooth(0, 0.45 * WORLD.gather, this.gathering ?? Infinity), f = tile.from!;
    const at = { c: f.c, x: times(f.x, 1 - 0.4 * k), y: times(f.y, 1 - 0.4 * k) };
    return { tile, at, alpha: tile.fromAlpha * (1 - k), near: size(sub(this.pos, f.c)), live: false };
  }

  /* ------------------------------------------------- opening a work */

  /**
   * Fly a work to `rect`, where the lightbox draws it. `done` runs as it lands.
   * With another work open, that one goes home and you travel to this one first.
   */
  open(key: string, rect: ScreenRect, done: () => void) {
    const tile = this.byKey.get(key);
    if (!tile) { done(); return; }
    this.endPress();
    this.letGo();
    this.settle();
    this.glide = null;
    this.vel = [0, 0, 0];
    this.vYaw = this.vPitch = 0;
    this.throwTurn = [0, 0, 0];
    this.setHovered(null);
    this.hover.over = false;
    const o = this.out;
    if (o?.tile === tile && o.to === 1 && o.t < 1) { o.rect = rect; o.done = done; return; } // on its way already
    const hop = !!o && o.to === 1 && o.tile !== tile && !this.reduce;
    const back = this.homing.find((h) => h.tile === tile); // the one just left, wanted again
    if (hop) {
      if (o.t > 0) this.homing.push({ ...o, alpha: 1, t0: o.t, clock: 0 });
      this.setOff(tile);
    } else this.trip = null;
    this.homing = hop ? this.homing.filter((h) => h !== back) : [];
    const t = this.reduce ? 1 : o?.tile === tile ? o.t : back?.t ?? 0;
    this.out = { tile, rect, alpha: 1, alphaTo: 1, t, t0: t, to: 1, clock: 0, wait: hop ? WORLD.wait : 0, ms: hop ? WORLD.pickup : WORLD.dive, done };
    this.start();
  }

  /**
   * The open work is about to be left for another: show ours again, exactly
   * where the lightbox has it, with the film at the same frame.
   */
  leave(rect: ScreenRect | null, video?: HTMLVideoElement) {
    const o = this.out;
    if (!o) return;
    if (rect) o.rect = rect;
    if (video) this.painter.borrow(o.tile.key, video);
    o.alpha = o.alphaTo = 1;
  }

  /** Where to stand to see a work, and which way to look: along the axes, or round the works. */
  private before(tile: Tile, round: boolean, side: number): { at: Vec; look: [number, number] } {
    const { pose, normal } = this.inPlace(tile, 1), n = times(normal, side), e = this.eye();
    const tan = Math.tan((settings.fov * Math.PI) / 360);
    const free = Math.max(0.3, (e.w - this.inset) / e.h);
    const d = Math.max(
      size(pose.y) / (2 * tan * WORLD.stand), size(pose.x) / (2 * tan * free * WORLD.stand * 1.5),
      settings.third ? this.arm * 1.4 : 1,
    );
    const at = add(pose.c, n, d);
    if (settings.solid) at[1] = Math.max(at[1], settings.amp + 1.2);
    const to = sub(pose.c, at);
    return { at: round ? this.polar(at) : at, look: [Math.atan2(to[0], -to[2]), Math.atan2(to[1], Math.hypot(to[0], to[2]))] };
  }

  private polar(p: Vec): Vec {
    const v = sub(p, this.middle());
    return [Math.atan2(v[0], v[2]), v[1], Math.hypot(v[0], v[2])];
  }

  private setOff(tile: Tile) {
    const round = this.layout.closed, t = this.trip;
    // The figure goes flying: from the ground the works are mostly out of reach.
    if (settings.walk) change({ walk: false });
    this.walking = false;
    this.grounded = false;
    this.launch = 0;
    const { pose, normal } = this.inPlace(tile, 1);
    const side = !round && dot(normal, sub(this.pos, pose.c)) < 0 ? -1 : 1;
    if (t && t.round === round) { t.tile = tile; t.side = side; return; }
    this.trip = { tile, round, side, at: round ? this.polar(this.pos) : [...this.pos], vel: [0, 0, 0], look: [this.yaw, this.pitch], vLook: [0, 0], rush: 0 };
  }

  /** You, on your way to a work. */
  private journey(dt: number) {
    const t = this.trip!, w = WORLD.rush;
    const to = this.before(t.tile, t.round, t.side), gap = sub(to.at, t.at);
    if (t.round) gap[0] = near(gap[0]);
    // Swing out on the way, the more the further there is to go, so as not to go through the works.
    if (t.round) gap[2] += Math.min(30, Math.abs(gap[0]) * to.at[2] * WORLD.swing);
    else {
      const n = times(this.inPlace(t.tile, 1).normal, t.side);
      const across = size(add(gap, n, -dot(gap, n)));
      for (const i of [0, 1, 2]) gap[i]! += n[i]! * Math.min(30, across * WORLD.swing);
    }
    // A spring that arrives without overshooting, worked out exactly, whatever the frame rate.
    const f = Math.exp(-w * dt);
    const spring = (gap: number, v: number): [number, number] => {
      const b = v - w * gap;
      return [gap + (-gap + b * dt) * f, (v - w * b * dt) * f];
    };
    const was = this.pos;
    for (const i of [0, 1, 2]) { const [d, v] = spring(gap[i]!, t.vel[i]!); t.at[i]! += d; t.vel[i] = v; }
    for (const i of [0, 1]) { const [d, v] = spring(near(to.look[i]! - t.look[i]!), t.vLook[i]!); t.look[i]! += d; t.vLook[i] = v; }
    if (t.round) {
      const c = this.middle(), [a, y, r] = t.at;
      this.pos = [c[0] + Math.sin(a) * r, c[1] + y, c[2] + Math.cos(a) * r];
    } else this.pos = [...t.at];
    if (settings.solid) this.pos[1] = Math.max(this.pos[1], this.ground(this.pos[0], this.pos[2]) + 0.35);
    this.yaw = t.look[0];
    this.pitch = clamp(t.look[1], -1.55, 1.55);

    const v = times(sub(this.pos, was), 1 / dt), pace = size(v);
    t.rush += (Math.min(1, pace / 45) - t.rush) * (1 - Math.exp(-9 * dt));
    // The figure flies along, facing where it is going until it is there.
    this.carry();
    const going = Math.hypot(v[0], v[2]) > 5 ? Math.atan2(v[0], -v[2]) : this.yaw, before = this.facing;
    this.facing += near(going - this.facing) * (1 - Math.exp(-7 * dt));
    this.pose(dt, times(v, Math.min(1, 24 / (pace || 1))), false, near(this.facing - before) / dt);
    if (pace < 0.02 && size(gap) < 0.02 && t.rush < 0.01) this.trip = null;
  }

  /** You take over: no more travelling. */
  private stay() { this.trip = null; this.glide = null; this.orbit = null; }

  /** The lightbox shows the work now: ours, underneath it, can go. */
  handOver() {
    if (!this.out || this.out.to !== 1) return;
    this.out.alphaTo = 0;
    this.start();
  }

  /**
   * Fly back into the world from `rect`: the work that was opened, or the one
   * the arrows went on to. No rect: turn round from wherever the flight is.
   * `video`: what the lightbox was playing, to carry on from its very frame.
   */
  close(key: string, rect: ScreenRect | null, video?: HTMLVideoElement) {
    const tile = this.byKey.get(key) ?? this.out?.tile;
    if (!tile) return;
    const prev = this.out;
    // The others are all but invisible: turn the globe behind the scenes.
    if (prev?.tile !== tile) this.present(tile, 1);
    const from = rect ?? prev?.rect;
    if (!from) return;
    const t = this.reduce ? 0 : rect ? 1 : prev?.t ?? 1;
    if (video) this.painter.borrow(key, video);
    this.out = { tile, rect: from, alpha: 1, alphaTo: 1, t, t0: t, to: 0, clock: 0, wait: 0, ms: WORLD.dive };
    this.start();
  }

  /** Turn the globe by share `k` of what brings a work round to you. */
  private present(tile: Tile, k: number) {
    if (!this.layout.closed) return;
    const at = this.spun(tile.slot.c), me = sub(this.pos, this.middle());
    if (Math.hypot(me[0], me[2]) < 0.01) return;
    this.turnGlobe(UP, near(Math.atan2(me[0], me[2]) - Math.atan2(at[0], at[2])) * k);
  }

  /** A flat rect on the screen as a pose, a little way in front of the camera. */
  private flat(r: ScreenRect, tile: Tile): Pose {
    const eye = this.eye();
    const d = Math.max(0.3, size(sub(this.pos, this.inPlace(tile, 1).pose.c)) * 0.4);
    const px = (eye.tan * d) / (eye.h / 2);
    const x = (r.left + r.width / 2 - eye.cx) * px, y = (eye.cy - r.top - r.height / 2) * px;
    return {
      c: add(add(add(eye.at, eye.ahead, d), eye.right, x), eye.up, y),
      x: times(eye.right, r.width * px),
      y: times(eye.up, r.height * px),
    };
  }

  /* ----------------------------------------------------- you, in it */

  private eye(): Eye {
    const sy = Math.sin(this.yaw), cy = Math.cos(this.yaw), sp = Math.sin(this.pitch), cp = Math.cos(this.pitch);
    const w = this.stage.clientWidth || 1, h = this.stage.clientHeight || 1;
    return {
      at: this.pos,
      right: [cy, 0, sy],
      up: [-sy * sp, cp, cy * sp],
      ahead: [sy * cp, sp, -cy * cp],
      tan: Math.tan((settings.fov * Math.PI) / 360) * (1 + (this.trip?.rush ?? 0) * WORLD.rushWide),
      w, h, cx: (w - this.insetNow) / 2, cy: (h - this.lowNow) / 2,
    };
  }

  /** The way from the camera through a point of the screen. */
  private ray(x: number, y: number): Vec {
    const e = this.eye(), k = e.tan / (e.h / 2);
    return unit(add(add(e.ahead, e.right, (x - e.cx) * k), e.up, (e.cy - y) * k));
  }

  /** The panel covers this much of the right of the screen, or of the bottom: look at the middle of the rest. */
  setInset(px: number, low = 0) {
    this.low = low;
    this.inset = px;
    if (!this.live || !this.revealed) this.insetNow = px;
    if (this.live && !this.arrived) { const [at, yaw, pitch] = this.spot("home"); this.pos = at; this.yaw = yaw; this.pitch = pitch; this.carry(); }
  }

  private spot(name: Spot): [Vec, number, number] {
    this.rescale();
    const c = this.middle(), { half, radius } = this.layout;
    const u = this.scale * settings.explode;
    const tall = Math.max(half * u, 1), wide = Math.max(radius * u, 1);
    const tan = Math.tan((settings.fov * Math.PI) / 360);
    const w = (this.stage.clientWidth || 1) - this.inset, h = this.stage.clientHeight || 1;
    const back = Math.max(tall / (WORLD.fitH * tan), (wide * 1.06) / (WORLD.fitW * tan * (w / h))) + (this.layout.closed ? 0 : 1);
    // The figure stands ahead of the camera: before the works, not among or behind them.
    const room = settings.third ? this.arm + 12 : 0;
    if (name === "home" && isAsStarted()) {
      const deg = Math.PI / 180, yaw = near(START.heading * deg);
      // On a narrow screen, as much further back as it takes to see all the works.
      const more = Math.max(0, Math.max(back, room) - ((c[0] - START.x) * Math.sin(yaw) - (c[2] - START.z) * Math.cos(yaw)));
      return [[START.x - Math.sin(yaw) * more, START.y, START.z + Math.cos(yaw) * more], yaw, START.pitch * deg];
    }
    if (name === "top") return [[c[0], c[1] + back * 1.15, c[2] + 0.01], 0, -1.55];
    if (name === "inside") return [[...c], this.yaw, 0];
    if (name === "below") return [[c[0], Math.max(settings.amp + 1.2, 1.2), c[2] + wide * 0.75], 0, 0.75];
    if (this.formation === "sea") return [[c[0], settings.amp + 7, c[2] + wide + 14], 0, -0.16];
    // A little below its middle, so the ground fills the lower half.
    return [[c[0], Math.max(settings.amp + 1.5, c[1] - tall * 0.16), c[2] + Math.max(back + (this.layout.closed ? wide * 0.3 : 0), room + (this.layout.closed ? wide : 0))], 0, 0.012];
  }

  go(name: Spot) {
    if (settings.walk) return;
    this.glideTo(this.spot(name), WORLD.glide);
  }

  /** Glide to a place or a direction, given in the panel; what is left out stays. Angles in degrees. */
  goTo(to: { x?: number; y?: number; z?: number; heading?: number; pitch?: number }) {
    const deg = Math.PI / 180, you = settings.third ? this.me : this.pos;
    const at: Vec = [to.x ?? you[0], to.y ?? you[1], to.z ?? you[2]];
    const yaw = to.heading === undefined ? this.yaw : to.heading * deg;
    const pitch = to.pitch === undefined ? this.pitch : clamp(to.pitch * deg, -1.55, 1.55);
    this.glideTo([settings.third ? this.behind(at, yaw, pitch) : at, yaw, pitch], WORLD.glide * 0.6);
  }

  private glideTo(to: [Vec, number, number], ms: number) {
    if (this.out) return;
    this.trip = null;
    this.vel = [0, 0, 0];
    this.vYaw = this.vPitch = 0;
    to[1] = this.yaw + near(to[1] - this.yaw);
    this.glide = { from: [this.pos, this.yaw, this.pitch], to, clock: 0, ms: this.reduce ? 1 : ms };
    this.start();
  }

  /** Look at the figure from a side, for changing it: the camera goes round and comes as near as it helps. */
  regard(side: Side) {
    if (this.out) return;
    this.stay();
    const [turn, pitch, camera] = SIDES[side];
    this.orbit = [this.facing + turn, pitch];
    const was = this.gaze && settings.camera === this.gaze.near ? this.gaze.was : settings.camera;
    // As near as shows all of it, however tall or big-headed it has been made.
    const tall = this.headHeight() / settings.stature;
    const h = this.stage.clientHeight || 1, room = h / Math.max(h * 0.3, h - this.low);
    const near = side === "back" ? was : camera * (side === "face" ? 1 : room) * (side === "face" ? Math.max(0.7, settings.head * settings.headLong) : Math.max(0.8, tall));
    this.gaze = side === "back" ? null : { face: side === "face", was, near, aim: settings.aim };
    change({ third: true, camera: near });
    this.start();
  }

  /** The middle of its head over its feet, units. */
  private headHeight() { return this.figure ? this.figure.head.at[1] - this.me[1] : settings.stature * 0.93; }

  /** Hold a direction down, or let it go: the panel's buttons and the phone's pad. */
  push(id: string, way: Push | null) {
    if (way) { this.held.set(id, way); this.stay(); } else this.held.delete(id);
  }

  private letGo = () => { this.held.clear(); this.shift = false; };

  jump() {
    if (!settings.walk) return;
    if (this.grounded) { this.vel[1] = settings.jump * (settings.third ? Math.sqrt(settings.stature / 2.2) : 1); this.grounded = false; }
    else if (settings.third) change({ walk: false });
  }

  read(): Reading {
    const you = settings.third ? this.me : this.pos;
    const c = this.middle(), e = this.eye(), d = sub(c, this.pos);
    const z = dot(d, e.ahead), k = e.h / 2 / e.tan / Math.max(Math.abs(z), 0.01);
    return {
      x: you[0], y: you[1], z: you[2], eye: this.pos,
      heading: (((this.yaw * 180) / Math.PI) % 360 + 360) % 360, pitch: (this.pitch * 180) / Math.PI,
      speed: this.glide ? 0 : size(this.vel), distance: size(d),
      marker: { x: e.cx + dot(d, e.right) * k, y: e.cy - dot(d, e.up) * k, ahead: z > 0 },
      fps: Math.round(1 / this.pace), target: this.hovered?.el.dataset.title ?? "", globe: c,
    };
  }

  /** The picture as it is now, for Save PNG. */
  picture(done: (png: Blob | null) => void) {
    this.render(); // WebGL forgets its picture once the browser has shown it.
    this.painter.canvas.toBlob(done);
  }

  /* ------------------------------------------------------------- loop */

  private start() {
    if (this.frame || !this.live) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const real = this.last ? (now - this.last) / 1000 : 0;
    this.last = now;
    if (!real || this.covered()) return;
    this.watch(real);
    this.step(Math.min(0.05, real));
    this.render();
    this.onFrame?.();
    // A work is open and everything has settled: nothing moves until it closes.
    const o = this.out;
    if (o && o.to === 1 && o.t === 1 && o.alpha === o.alphaTo && !this.trip && !this.homing.length && !this.waiting) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
  };

  /** Less sharp rather than less smooth: a machine that cannot keep up gets fewer pixels. */
  private watch(dt: number) {
    if (dt > 0.25) return; // a tab in the background, not a slow machine
    this.pace += (dt - this.pace) * 0.06;
    this.slow = this.pace > 1 / 42 ? this.slow + 1 : 0;
    if (this.slow > 45 && this.quality > 0.4) { this.quality *= 0.8; this.slow = 0; }
  }

  /**
   * Whether the intro (components/loader.tsx) still hides the page. Nothing is
   * drawn under it, so the drawing has the machine to itself; you come down to
   * the globe as the black clears.
   */
  private covered() {
    if (this.revealed) return false;
    const intro = document.getElementById("intro-loader");
    this.revealed = !intro || intro.hasAttribute("data-leaving");
    if (this.revealed) {
      this.arrived = true;
      const home = this.spot("home");
      if (!this.reduce) {
        this.pos = add(home[0], [30, 34, 90]);
        this.yaw = -0.35;
        this.pitch = -0.32;
        this.glideTo(home, WORLD.arrive);
      }
    }
    return !this.revealed;
  }

  /** Everyone is where they were going. */
  private settle() {
    this.gathering = null;
    this.leaving = [];
  }

  private rescale() {
    const r = this.layout.radius;
    // The other shapes keep the works about as big as the globe has them.
    const like = this.formation === "globe" ? r : Math.max(1.7, Math.sqrt(this.tiles.length / 9));
    // A ring of three would otherwise be three giants.
    this.scale = Math.min(settings.radius / like, settings.radius * 0.62);
  }

  private step(dt: number) {
    const W = WORLD, live = dt * settings.time;
    if (settings.formation !== this.formation) this.place(this.items);
    this.rescale();
    this.insetNow += (this.inset - this.insetNow) * (1 - Math.exp(-7 * dt));
    this.lowNow += (this.low - this.lowNow) * (1 - Math.exp(-7 * dt));

    if (!settings.paused && !this.reduce) this.time += live * settings.speed;
    this.clock += live;
    this.stir(dt);

    if (this.gathering !== null) {
      this.gathering += dt * 1000;
      if (this.gathering >= W.gather + W.stagger) this.settle();
    }

    for (const h of this.homing) {
      h.clock += dt * 1000;
      h.t = h.t0 * (1 - easeInOut(Math.min(1, h.clock / W.homeward)));
    }
    this.homing = this.homing.filter((h) => h.clock < W.homeward);
    if (this.trip) this.journey(dt);

    const o = this.out;
    if (o) {
      if (o.t !== o.to) {
        o.clock += dt * 1000;
        const k = clamp((o.clock - o.wait) / o.ms, 0, 1);
        o.t = k === 1 ? o.to : mix(o.t0, o.to, easeInOut(k));
      }
      o.alpha += (o.alphaTo - o.alpha) * (1 - Math.exp(-14 * dt));
      if (Math.abs(o.alphaTo - o.alpha) < 0.01) o.alpha = o.alphaTo;
      if (o.t === o.to) {
        const done = o.done;
        o.done = undefined;
        if (o.to === 0) this.out = null;
        done?.();
      }
    } else {
      if (!this.trip) this.travel(dt);
      this.revolve(dt, live);
    }

    if (this.mouse && !this.press && !this.out) this.setHovered(this.at(this.mouse.x, this.mouse.y));
    const k = 1 - Math.exp(-7 * dt);
    for (const t of this.tiles) {
      const to = t === this.hovered && !this.press && !this.out ? 1 : 0;
      t.soft = Math.abs(to - t.soft) < 0.01 ? to : t.soft + (to - t.soft) * k;
    }
  }

  /** You, moving. */
  private travel(dt: number) {
    const g = this.glide;
    this.back = clamp(this.back + (settings.third ? dt : -dt) / 0.45, 0, 1);
    if (this.reduce) this.back = settings.third ? 1 : 0;
    if (g) {
      g.clock += dt * 1000;
      const k = Math.min(1, g.clock / g.ms), e = easeInOut(k);
      this.pos = mixVec(g.from[0], g.to[0], e);
      this.yaw = mix(g.from[1], g.to[1], e);
      this.pitch = mix(g.from[2], g.to[2], e);
      if (k === 1) this.glide = null;
      if (this.back > 0) {
        const was = this.me;
        this.carry();
        this.walking = settings.walk;
        this.grounded = false;
        this.launch = 0;
        this.pose(dt, times(sub(this.me, was), 1 / dt), true);
        return;
      }
      if (!settings.walk) return;
    }
    if (this.back > 0) { this.roam(dt); return; }

    const walk = settings.walk, { way, turn } = this.wish();
    const pace = settings.travel * (this.shift ? WORLD.fast : 1) * (walk ? 0.6 : 1);
    const want = times(size(way) > 1 ? unit(way) : way, pace);
    const k = 1 - Math.exp(-WORLD.grip * dt);
    const fall = this.vel[1];
    this.vel = mixVec(this.vel, want, k);
    this.lookRound(dt, turn, k);

    if (walk) this.vel[1] = fall - settings.gravity * dt;
    this.pos = add(this.pos, this.vel, dt);

    if (walk) {
      const floor = this.ground(this.pos[0], this.pos[2]) + WORLD.eye;
      // On the ground you go up and down with it; a wave passing under you does not throw you.
      const hold = this.grounded && settings.gravity > 0 && this.vel[1] <= 0 && this.pos[1] < floor + 0.8;
      if (this.pos[1] <= floor || hold) {
        this.pos[1] = this.pos[1] < floor - 1 ? this.pos[1] + (floor - this.pos[1]) * (1 - Math.exp(-14 * dt)) : floor;
        this.vel[1] = 0;
        this.grounded = true;
      } else this.grounded = false;
    } else if (settings.solid) {
      const floor = this.ground(this.pos[0], this.pos[2]) + WORLD.clearance;
      if (this.pos[1] < floor) { this.pos[1] = floor; this.vel[1] = Math.max(0, this.vel[1]); }
    }
    // The figure goes along, for when it is seen again.
    this.me = this.anchor = add(this.pos, UP, -WORLD.eye);
    this.reach = 0;
    this.facing = this.yaw;
    this.walking = walk;
    this.launch = 0;
  }

  /** The way you are pressing, and how you are turning. */
  private wish(): { way: Vec; turn: number } {
    const eye = this.eye(), walk = settings.walk;
    const flat = walk ? unit([Math.sin(this.yaw), 0, -Math.cos(this.yaw)]) : eye.ahead;
    let way: Vec = [0, 0, 0], turn = 0;
    for (const p of this.held.values()) {
      if (p === "ahead") way = add(way, flat);
      else if (p === "back") way = add(way, flat, -1);
      else if (p === "right") way = add(way, eye.right);
      else if (p === "left") way = add(way, eye.right, -1);
      else if (p === "turnl") turn -= 1;
      else if (p === "turnr") turn += 1;
      else if (p === "up" || p === "y+") way = add(way, UP);
      else if (p === "down" || p === "y-") way = add(way, UP, -1);
      else way = add(way, p[0] === "x" ? [1, 0, 0] : [0, 0, 1], p[1] === "-" ? -1 : 1);
    }
    return { way: walk ? [way[0], 0, way[2]] : way, turn };
  }

  private lookRound(dt: number, turn: number, k: number) {
    if (this.press) return;
    this.vYaw += (turn * WORLD.turn - this.vYaw) * k;
    this.vPitch -= this.vPitch * k;
    this.yaw += this.vYaw * dt;
    this.pitch = clamp(this.pitch + this.vPitch * dt, -1.55, 1.55);
  }

  /* ------------------------------------------------ seen from behind */

  /** From the camera to the figure, units. */
  private get arm() { return settings.camera * (settings.stature / 2.2); }

  /** Where the camera is, looking this way at the figure standing here. */
  private behind(at: Vec, yaw: number, pitch: number, arm = this.arm): Vec {
    const cp = Math.cos(pitch);
    return add([at[0], at[1] + settings.aim * settings.stature + this.raise, at[2]], [Math.sin(yaw) * cp, Math.sin(pitch), -Math.cos(yaw) * cp], -arm);
  }

  /** Put the figure where the camera is looking: the other way round from `roam`. */
  private carry() {
    const off = sub(this.behind([0, 0, 0], this.yaw, this.pitch), [0, 0, 0]);
    this.me = this.back > 0 ? sub(this.pos, off) : add(this.pos, UP, -WORLD.eye);
    this.anchor = this.me;
    this.reach = this.arm;
    this.facing += near(this.yaw - this.facing) * 0.08;
  }

  /** You, moving, as a figure: on foot it has weight and has to turn, sitting it floats. */
  private roam(dt: number) {
    const W = WORLD, walk = settings.walk, tall = settings.stature / 2.2;
    const ease = (rate: number) => 1 - Math.exp(-rate * dt);
    const { way, turn } = this.wish();
    if (walk !== this.walking) {
      this.walking = walk;
      // From the ground it sits down first, and only then lifts off.
      this.launch = !walk && this.grounded ? (settings.yogi ? W.settle : 0.01) : 0;
      if (walk) this.grounded = false;
    }
    const was = this.me, turned0 = this.facing;
    const pushing = Math.hypot(way[0], way[2]) > 0.01, aim = Math.atan2(way[0], -way[2]);

    if (walk) {
      const off = pushing ? near(aim - this.facing) : 0;
      if (this.grounded) {
        // It goes where it faces: turning round takes a few steps, and speed.
        this.facing += off * ease(settings.pivot);
        const pace = pushing ? settings.travel * (this.shift ? settings.sprint : settings.run) * Math.max(0.15, Math.cos(off)) : 0;
        const now = Math.hypot(this.vel[0], this.vel[2]), v = now + (pace - now) * ease(pushing ? settings.legs : settings.legs * 1.8);
        this.vel = [Math.sin(this.facing) * v, this.vel[1], -Math.cos(this.facing) * v];
      } else if (pushing) {
        this.facing += off * ease(3);
        const k = ease(settings.steer), pace = settings.travel * settings.run;
        this.vel = [mix(this.vel[0], way[0] * pace, k), this.vel[1], mix(this.vel[2], way[2] * pace, k)];
      }
      this.vel[1] -= settings.gravity * dt;
    } else if (this.launch > 0) {
      this.launch -= dt;
      this.vel = [0, this.launch > 0 ? 0 : settings.lift * tall, 0];
    } else {
      const pace = settings.travel * (this.shift ? W.fast : 1);
      this.vel = mixVec(this.vel, times(size(way) > 1 ? unit(way) : way, pace), ease(settings.drift));
      if (pushing) this.facing += near(aim - this.facing) * ease(4);
    }
    this.me = add(this.me, this.vel, dt);

    const floor = this.mesh(this.me[0], this.me[2]);
    if (walk) {
      // Down a slope it keeps its feet on the ground instead of sailing off every crest.
      const hold = this.grounded && settings.gravity > 0 && this.vel[1] <= 0 && this.me[1] < floor + 0.7 * tall;
      if (this.me[1] <= floor || hold) {
        if (!this.grounded && this.vel[1] < -5 && settings.interact && settings.clickRipples) this.drop(this.me[0], this.me[2], clamp(-this.vel[1] / 18, 0.2, 1));
        this.me = [this.me[0], floor, this.me[2]];
        if (!this.grounded) this.anchor = [this.anchor[0], Math.max(this.anchor[1], floor - 1), this.anchor[2]];
        this.pose(0, this.vel, false); // the fall it lands with, before it is forgotten
        this.grounded = true;
        this.vel[1] = 0;
      } else this.grounded = false;
    } else {
      this.grounded = this.launch > 0;
      if (this.launch > 0) this.me = [this.me[0], floor, this.me[2]];
      else if (settings.solid && this.me[1] < floor + 0.1) {
        this.me = [this.me[0], floor + 0.1, this.me[2]];
        this.vel[1] = Math.max(0, this.vel[1]);
        // Pressed down onto the ground: it gets up.
        if ([...this.held.values()].some((p) => p === "down" || p === "y-")) { this.grounded = true; change({ walk: true }); this.walking = true; }
      }
    }

    this.lookRound(dt, turn, ease(W.grip));
    if (this.orbit) {
      const [yaw, pitch] = this.orbit, k = this.reduce ? 1 : ease(4.5), off = near(yaw - this.yaw);
      this.yaw += off * k;
      this.pitch += (pitch - this.pitch) * k;
      if (Math.abs(off) + Math.abs(pitch - this.pitch) < 0.004) this.orbit = null;
    }
    if (this.press || turn) this.looked = this.last;
    const gone = Math.hypot(this.vel[0], this.vel[2]);
    if (gone > 1 && this.last - this.looked > W.patience) {
      this.yaw += Math.sin(near(this.facing - this.yaw)) * settings.chase * Math.min(1, gone / 6) * dt;
    }

    // Close on its heels over the ground, slower up and down: running over waves would shake the picture.
    const a = this.anchor, side = ease(16 * settings.steady), rise = ease((walk && this.grounded ? 5 : 12) * settings.steady);
    this.anchor = [mix(a[0], this.me[0], side), mix(a[1], this.me[1], rise), mix(a[2], this.me[2], side)];
    // Moving off, the camera goes back to following, from as far as before.
    if (this.gaze && (pushing || settings.aim !== this.gaze.aim)) {
      const { was, near } = this.gaze;
      this.gaze = null;
      this.orbit = null;
      if (settings.camera === near) change({ camera: was });
    }
    const raise = this.gaze ? this.headHeight() * (this.gaze.face ? 1 : 0.5) - settings.aim * settings.stature : 0;
    this.raise += (raise - this.raise) * ease(5);
    this.reach += (this.arm - this.reach) * ease(8);
    const out = this.behind(this.anchor, this.yaw, this.pitch, this.reach);
    this.pos = mixVec(add(this.me, UP, W.eye), out, easeInOut(this.back));
    if (settings.solid) this.pos[1] = Math.max(this.pos[1], this.ground(this.pos[0], this.pos[2]) + 0.35);
    this.pose(dt, times(sub(this.me, was), 1 / dt), false, near(this.facing - turned0) / dt);
  }

  private mesh(x: number, z: number) { return meshAt(x, z, settings, this.moment()); }

  /** Have the figure hold itself as it is moving. */
  private pose(dt: number, v: Vec, carried: boolean, turning = 0) {
    if (this.reduce && carried) v = [0, 0, 0];
    const moment = this.moment();
    this.figure = this.body.move(dt, {
      at: this.me, heading: this.facing, speed: Math.hypot(v[0], v[2]), rise: v[1], turning,
      grounded: this.grounded, sitting: !settings.walk && settings.yogi, flying: !settings.walk, stature: settings.stature, form: settings, calm: this.reduce,
      ground: (x, z) => meshAt(x, z, settings, moment),
    });
  }

  /** The globe, turning. */
  private revolve(dt: number, live: number) {
    if (this.press?.globe) return;
    // One on its own would spend half its time with its back turned: it keeps facing you.
    const facing = this.focused ?? (this.tiles.length === 1 ? this.tiles[0]! : null);
    if (facing) { this.present(facing, 1 - Math.exp(-6 * dt)); return; }
    const spin = size(this.throwTurn);
    if (spin > 0.001) {
      this.turnGlobe(times(this.throwTurn, 1 / spin), spin * dt);
      this.throwTurn = times(this.throwTurn, Math.exp(-WORLD.friction * dt));
    }
    // Like a gyroscope it finds its axis again, wherever it was left.
    const a = (settings.tilt * Math.PI) / 180, to: Vec = [Math.sin(a), Math.cos(a), 0], y = this.axes[1];
    const about = cross(y, to), off = Math.atan2(size(about), dot(y, to));
    if (off > 0.0005) this.turnGlobe(size(about) > 1e-6 ? unit(about) : [0, 0, 1], off * (1 - Math.exp(-WORLD.upright * dt)));
    // It holds still under a pointer about to click.
    if (!this.reduce && !this.hovered) this.turnGlobe(this.axes[1], ((settings.spin * Math.PI) / 180) * live);
  }

  /** The pointer's hold on the ground, following it with a lag, as in the shader. */
  private stir(dt: number) {
    const h = this.hover;
    const k = 1 - Math.pow(1 - settings.follow, dt * 60);
    h.x += (h.tx - h.x) * k;
    h.z += (h.tz - h.z) * k;
    const on = settings.interact && h.over && !this.hovered && !this.out ? 1 : 0;
    h.on += (on - h.on) * (1 - Math.pow(0.9, dt * 60));
    if (!settings.interact) this.ripples.fill(0);
  }

  private render() {
    if (!this.live) return;
    const set = settings;
    const all = [...this.tiles.map((t) => this.see(t)), ...this.leaving.map((t) => this.sinking(t))];
    all.sort((a, b) => (a.near < 0 ? 1 : b.near < 0 ? -1 : b.near - a.near));
    this.drawn = all;
    if (!this.painter.ok) return;

    const list = all.map(({ tile, at, alpha }): Paint => ({
      key: tile.key, ...at, w: tile.w, h: tile.h, alpha,
      soft: tile.soft, ring: tile === this.focused, dot: !!tile.el.querySelector(".shop-dot"),
      out: Math.min(1, (this.away(tile)?.t ?? 0) * 3),
    }));
    const eye = this.eye();
    const sharp = Math.min(this.coarse ? 1.5 : 2, window.devicePixelRatio || 1) * this.quality;
    this.painter.resize(eye.w, eye.h, set.pixels > 1 ? 1 / set.pixels : sharp, set.pixels > 1);
    const white = document.documentElement.dataset.theme === "light" ? 1 : 0;
    const moment = this.moment();
    this.waiting = this.painter.draw(list, eye, this.formation === "globe" ? set : { ...set, shadow: 0 }, {
      ...moment,
      pointer: [this.hover.x, this.hover.z, this.hover.on],
      body: this.back > 0.25 && this.opened() < 1 ? this.figure : null,
      bodyShadow: this.shade(),
      dim: Math.min(1, this.opened() * 1.2) * WORLD.dim,
      dimTo: [white, white, white],
      ink: [1 - white, 1 - white, 1 - white],
    });
    // Only the videos that can be seen play, and none while a work is open over them.
    for (const { tile, alpha, at } of all) {
      const v = tile.video;
      if (!v) continue;
      const on = !this.out && !this.reduce && alpha > 0.3 && dot(sub(at.c, eye.at), eye.ahead) > 0;
      if (on && v.paused) void v.play().catch(() => undefined);
      else if (!on && !v.paused) v.pause();
    }
  }

  /** The figure's shadow: wider and fainter the higher it is. */
  private shade(): [number, number, number, number] {
    const [x, y, z] = this.me, up = Math.max(0, y - this.ground(x, z)) / settings.stature;
    return [x, z, settings.stature * (0.36 + up * 0.12), this.back > 0.25 ? 0.75 / (1 + up * 0.6) : 0];
  }

  /* ----------------------------------------------------------- input */

  /** The nearest work at a point of the stage. */
  private at(x: number, y: number): Tile | null {
    const r = this.ray(x, y);
    let best: Tile | null = null, depth = Infinity;
    for (const d of this.drawn) {
      if (!d.live) continue;
      const { c, x: X, y: Y } = d.at, n = cross(X, Y), k = dot(r, n);
      if (Math.abs(k) < 1e-9) continue;
      const to = sub(c, this.pos), s = dot(to, n) / k;
      if (s <= 0 || s >= depth) continue;
      const p = sub(times(r, s), to);
      if (Math.abs(dot(p, X) / dot(X, X)) <= 0.5 && Math.abs(dot(p, Y) / dot(Y, Y)) <= 0.5) { best = d.tile; depth = s; }
    }
    return best;
  }

  private setHovered(t: Tile | null) {
    if (t === this.hovered) return;
    this.hovered = t;
    this.stage.classList.toggle("is-over", !!t);
    this.onHover(t?.el ?? null);
  }

  /** The pointer on the ground, taken as level, as the shader does. */
  private touch(x: number, y: number): boolean {
    const r = this.ray(x, y), s = -this.pos[1] / r[1], h = this.hover;
    if (!settings.interact || !(s > 0) || s > settings.horizon) { h.over = false; return false; }
    h.tx = this.pos[0] + r[0] * s;
    h.tz = this.pos[2] + r[2] * s;
    if (!h.seen) { h.x = h.tx; h.z = h.tz; h.seen = true; }
    h.over = true;
    return true;
  }

  private drop(x: number, z: number, strength = 1) {
    this.ripples.set([x, z, this.clock, strength], this.ripple * 4);
    this.ripple = (this.ripple + 1) % (this.ripples.length / 4); // the oldest goes
  }

  private trail() {
    const h = this.hover;
    if (settings.trail <= 0) return;
    if (!h.trail) { h.trail = [h.tx, h.tz]; return; }
    if (Math.hypot(h.trail[0] - h.tx, h.trail[1] - h.tz) >= settings.trailSpacing) {
      this.drop(h.tx, h.tz, settings.trail);
      h.trail = [h.tx, h.tz];
    }
  }

  /** Distance between the two fingers of a pinch. */
  private span() {
    const [a, b] = [...this.pointers.values()];
    return a && b ? Math.hypot(a.x - b.x, a.y - b.y) : 0;
  }

  /** Radians the globe turns for a px dragged, so its surface stays under the pointer. */
  private lever() {
    const r = this.layout.radius * this.scale * settings.explode, e = this.eye();
    return (e.tan * Math.max(0.5, size(sub(this.middle(), this.pos)) - r)) / (e.h / 2) / Math.max(r, 0.1);
  }
  /** Radians you turn for a px dragged. */
  private get grab() { return (settings.fov * Math.PI) / 180 / (this.stage.clientHeight || 1); }

  private onDown = (e: PointerEvent) => {
    if (!this.live || this.out || this.pointers.size >= 2 || (e.pointerType === "mouse" && e.button !== 0)) return;
    // The keyboard goes back from the panel to the world. Not a tile: focus there means the globe should turn to it.
    if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
    const s = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    this.pointers.set(e.pointerId, s);
    this.stay();
    this.vYaw = this.vPitch = 0;
    if (this.press) {
      this.press.pinch = this.span();
      this.press.moved = true;
      this.hover.over = false;
    } else {
      const tile = this.at(s.x, s.y);
      const outside = size(sub(this.pos, this.middle())) > this.layout.radius * this.scale * settings.explode * 1.05;
      const globe = !!tile && this.layout.closed && outside;
      if (globe) this.throwTurn = [0, 0, 0];
      this.press = { samples: [s], sx: s.x, sy: s.y, tile, globe, moved: false, pinch: 0 };
      if (e.pointerType === "touch" && !tile) {
        this.hover.trail = null;
        if (this.touch(s.x, s.y) && settings.clickRipples) this.drop(this.hover.tx, this.hover.tz);
      }
    }
    // Stop the browser starting its own image drag or text selection.
    e.preventDefault();
  };

  private onMove = (e: PointerEvent) => {
    if (!this.live || this.out) return;
    const mouse = e.pointerType !== "touch";
    if (mouse) {
      const inside = this.stage.contains(e.target as Node | null);
      this.mouse = inside ? { x: e.clientX, y: e.clientY } : null;
      if (!inside && !this.press) { this.setHovered(null); this.hover.over = false; this.hover.trail = null; }
      else if (inside && this.touch(e.clientX, e.clientY)) this.trail();
    }
    const p = this.press, was = this.pointers.get(e.pointerId);
    if (!p || !was) return;
    const s = { x: e.clientX, y: e.clientY, t: e.timeStamp };
    this.pointers.set(e.pointerId, s);

    if (this.pointers.size === 2) {
      // Two fingers: apart to go in, together to go out, sideways and up and down to slide.
      const d = this.span(), eye = this.eye(), px = settings.travel * 0.0016;
      if (settings.third) { if (p.pinch && d) this.pull(p.pinch / d); p.pinch = d; return; }
      if (p.pinch && d) this.pos = add(this.pos, eye.ahead, Math.log(d / p.pinch) * settings.travel * 1.4);
      p.pinch = d;
      this.pos = add(add(this.pos, eye.right, -(s.x - was.x) * px), eye.up, (s.y - was.y) * px);
      return;
    }
    p.samples.push(s);
    if (p.samples.length > 8) p.samples.shift();
    if (!p.moved) {
      if (Math.hypot(s.x - p.sx, s.y - p.sy) < WORLD.tapSlop) return;
      p.moved = true;
    }
    this.stage.classList.add("is-panning");
    const dx = s.x - was.x, dy = s.y - was.y;
    if (p.globe) {
      const k = this.lever();
      this.turnGlobe(UP, dx * k);
      this.turnGlobe(this.eye().right, dy * k);
    } else {
      this.yaw -= dx * this.grab;
      this.pitch = clamp(this.pitch + dy * this.grab, -1.55, 1.55);
      if (!mouse && this.hover.over && this.touch(s.x, s.y)) this.trail();
    }
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || !this.pointers.delete(e.pointerId)) return;
    if (this.pointers.size) {
      // One finger of a pinch lifted: the other looks round.
      p.pinch = 0;
      p.samples = [];
      p.globe = false;
      return;
    }
    this.endPress();
    if (e.pointerType === "touch") { this.hover.over = false; this.hover.trail = null; }
    if (!p.moved) {
      if (e.type !== "pointerup") return;
      // Not while the works are changing places: it would open whatever was passing.
      if (p.tile) { if (this.gathering === null) this.onTap(p.tile.key); }
      else if (e.pointerType !== "touch" && settings.clickRipples && this.touch(e.clientX, e.clientY)) this.drop(this.hover.tx, this.hover.tz);
      return;
    }
    const v = velocity(p.samples, e.timeStamp);
    if (p.globe) {
      const k = this.lever();
      const spin = add(times(UP, v.x * k), this.eye().right, v.y * k), s = size(spin);
      this.throwTurn = s > WORLD.maxThrow ? times(spin, WORLD.maxThrow / s) : spin;
    } else {
      this.vYaw = -v.x * this.grab;
      this.vPitch = v.y * this.grab;
    }
  };

  private endPress() {
    this.press = null;
    this.pointers.clear();
    this.stage.classList.remove("is-panning");
  }

  private onLeave = () => {
    this.mouse = null;
    this.setHovered(null);
    this.hover.over = false;
    this.hover.trail = null;
  };

  /** The camera nearer or further. */
  private pull(k: number) { change({ camera: clamp(settings.camera * k, 2.5, 40) }); }

  private onWheel = (e: WheelEvent) => {
    if (!this.live) return;
    e.preventDefault();
    if (this.out) return;
    this.stay();
    const px = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    // A trackpad pinch arrives as a wheel with ctrl held, in much smaller steps.
    const d = clamp(e.deltaY * px, -120, 120) * (e.ctrlKey ? 5 : 1);
    if (settings.third) { this.pull(Math.exp(d * 0.002)); return; }
    // Speed lost at `grip` a second covers speed / grip: a notch is always as far.
    const push = (-d / 100) * WORLD.wheel * WORLD.grip * (settings.travel / 12) * (e.shiftKey ? WORLD.fast : 1);
    this.vel = add(this.vel, this.ray(e.clientX, e.clientY), push);
  };

  /** Tabbing through the works brings each round. */
  private onFocus = (e: FocusEvent) => {
    if (!this.live || this.out || this.press) return;
    const el = (e.target as Element | null)?.closest<HTMLElement>("[data-slug]");
    const t = el && this.byKey.get(el.dataset.slug!);
    if (!t || !t.el.matches(":focus-visible")) return;
    this.focused = t;
    this.throwTurn = [0, 0, 0];
    if (this.layout.closed) return;
    const d = sub(this.inPlace(t, 1).pose.c, this.pos);
    this.glideTo([this.pos, Math.atan2(d[0], -d[2]), Math.atan2(d[1], Math.hypot(d[0], d[2]))], 700);
  };
  private onBlur = () => { this.focused = null; };

  private onKey = (e: KeyboardEvent) => {
    this.shift = e.shiftKey;
    if (!this.live || this.out || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.target instanceof Element && e.target.closest("input, select, textarea")) return;
    const way = KEYS[e.code];
    if (way) this.push(e.code, way);
    else if (e.code === "KeyV") { if (!e.repeat) change({ third: !settings.third }); }
    else if (e.code === "KeyF") { if (!e.repeat) change({ walk: !settings.walk }); }
    else if (e.code === "Space" && (settings.walk || settings.third) && !(e.target instanceof HTMLButtonElement)) {
      if (settings.walk) { if (!e.repeat) this.jump(); }
      else if (!e.repeat) this.push(e.code, "up");
    }
    else return;
    e.preventDefault();
  };
  private onKeyUp = (e: KeyboardEvent) => {
    this.shift = e.shiftKey;
    this.held.delete(e.code);
  };
}
