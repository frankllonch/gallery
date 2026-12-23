/**
 * The floating field: every work drifting on a canvas bigger than the screen
 * that wraps around on itself — go far enough left and you are back on the
 * right, the same up and down — so there is no edge, only more works.
 *
 * Plain physics, no library. Each work is an axis-aligned box that wanders
 * slowly and bounces off the other works (they never overlap, the wrap
 * included), and can be picked up and thrown — it keeps its speed when let go
 * and slows down on its own. Dragging the empty background, or scrolling,
 * moves the camera; the camera is never stopped by anything.
 *
 * The field writes transforms straight onto the DOM every frame; React only
 * renders the tiles once and is never asked to re-render for motion. Each
 * tile is drawn at the copy of its position nearest the screen, and the
 * canvas is always at least a screen plus the widest work across, so a work
 * is never needed on both sides of the screen at once.
 */

/* ------------------------------------------------------------- tunables */

export const FLOAT = {
  /** How much of the canvas the works cover; the rest is black. Lower = bigger canvas. */
  fill: 0.3,
  /** The canvas is at least this many screens wide and tall. */
  minScreens: 1.6,
  /** Space kept between two works, px. */
  gap: 28,
  /** Drifting speed when nothing touches them, px/s. */
  cruise: 11,
  /** How quickly a drifting work changes direction. */
  wander: 1.4,
  /** Friction, per second: how fast a thrown work slows down. Lower = longer glide. */
  friction: 1.1,
  /** Bounciness when two works collide (0 = dead stop, 1 = perfect bounce). */
  bounce: 0.55,
  /** Fastest a throw can go, px/s. */
  maxThrow: 2600,
  /** Pointer travel, px, past which a press is a drag and not a click. */
  tapSlop: 6,
  /** Friction on the camera after a background fling, per second. */
  panFriction: 4,
} as const;

/** Tile height for the current screen: every work is about the same size. */
export const floatHeight = (vw: number, vh: number) =>
  vw < 600 ? Math.round(Math.max(120, Math.min(190, vh * 0.2))) : Math.round(Math.max(170, Math.min(300, vh * 0.3)));

/** Wrap `v` into [0, m). */
const mod = (v: number, m: number) => ((v % m) + m) % m;
/** The shortest signed distance from 0 to `d` on a loop of length `m`. */
const near = (d: number, m: number) => d - m * Math.round(d / m);

/* ---------------------------------------------------------------- types */

interface Body {
  key: string;
  el: HTMLElement;
  w: number;
  h: number;
  /** Top-left corner on the canvas, always in [0, W) × [0, H). */
  x: number;
  y: number;
  vx: number;
  vy: number;
  /** Heading of the slow drift, radians. */
  heading: number;
  active: boolean;
  held: boolean;
}

export interface FloatItem {
  key: string;
  el: HTMLElement;
  /** Width over height of the cover. */
  aspect: number;
}

export interface Sample { x: number; y: number; t: number }

/* ---------------------------------------------------------------- field */

export class FloatField {
  private bodies = new Map<string, Body>();
  private order: Body[] = [];
  private W = 0;
  private H = 0;
  /** Widest and tallest work, for where a tile is drawn across the wrap. */
  private maxW = 0;
  private maxH = 0;
  private cam = { x: 0, y: 0, vx: 0, vy: 0 };
  private frame = 0;
  private last = 0;
  private frozen = false;
  /** Whether the field is the view: when not, it ignores input and writes nothing. */
  private live = false;
  private reduce = false;

  /** The press in progress: on a work, or on the background. */
  private press:
    | { kind: "body"; id: number; body: Body; ox: number; oy: number; sx: number; sy: number; dragging: boolean; samples: Sample[] }
    | { kind: "pan"; id: number; sx: number; sy: number; cx: number; cy: number; samples: Sample[] }
    | null = null;

  constructor(
    private stage: HTMLElement,
    private world: HTMLElement,
    private onTap: (key: string) => void,
  ) {
    this.reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    stage.addEventListener("pointerdown", this.onDown);
    stage.addEventListener("wheel", this.onWheel, { passive: false });
    window.addEventListener("pointermove", this.onMove);
    window.addEventListener("pointerup", this.onUp);
    window.addEventListener("pointercancel", this.onUp);
    window.addEventListener("resize", this.onResize);
  }

  destroy() {
    this.stop();
    this.live = false;
    this.stage.removeEventListener("pointerdown", this.onDown);
    this.stage.removeEventListener("wheel", this.onWheel);
    window.removeEventListener("pointermove", this.onMove);
    window.removeEventListener("pointerup", this.onUp);
    window.removeEventListener("pointercancel", this.onUp);
    window.removeEventListener("resize", this.onResize);
  }

  /**
   * Put the works on the canvas. Ones already placed keep their spot (so
   * coming back from the grid finds them where they were); new ones are
   * scattered at random where there is room.
   */
  place(items: readonly FloatItem[], activeKeys: ReadonlySet<string>) {
    const vw = window.innerWidth, vh = window.innerHeight;
    const h = floatHeight(vw, vh);
    this.world.style.setProperty("--float-h", `${h}px`);

    const g = FLOAT.gap;
    this.maxW = Math.max(...items.map((it) => Math.round(it.aspect * h)), 0) + g;
    this.maxH = h + g;
    const area = items.reduce((s, it) => s + (it.aspect * h + g) * (h + g), 0);
    const worldArea = Math.max(area / FLOAT.fill, vw * vh * FLOAT.minScreens * FLOAT.minScreens);
    const fresh = !this.W;
    if (fresh) {
      this.W = Math.max(vw * FLOAT.minScreens, Math.sqrt(worldArea * (vw / vh)));
      this.H = Math.max(vh * FLOAT.minScreens, worldArea / this.W);
    }
    // Never so small that a work could be needed on both sides of the screen at once.
    this.W = Math.max(this.W, vw + this.maxW + g);
    this.H = Math.max(this.H, vh + this.maxH + g);

    const next = new Map<string, Body>();
    const placed: Body[] = [];
    for (const it of items) {
      const w = Math.round(it.aspect * h);
      const old = this.bodies.get(it.key);
      const b: Body = old
        ? { ...old, el: it.el, w, h }
        : { key: it.key, el: it.el, w, h, x: 0, y: 0, vx: 0, vy: 0, heading: Math.random() * Math.PI * 2, active: true, held: false };
      b.active = activeKeys.has(it.key);
      if (!old) this.scatter(b, placed);
      placed.push(b);
      next.set(it.key, b);
    }
    this.bodies = next;
    this.order = placed;
    this.live = true;
    this.render();
  }

  /** Which works the filters let through. The others sink out and stop colliding. */
  setActive(activeKeys: ReadonlySet<string>) {
    for (const b of this.order) b.active = activeKeys.has(b.key);
  }

  /** Stop the motion (and the drag) for a moment — while a transition runs. */
  freeze(on: boolean) {
    this.frozen = on;
    this.last = 0;
  }

  /** Where a work is drawn on the stage, for the transition to and from the grid. */
  screenRect(key: string): { x: number; y: number; w: number; h: number } | null {
    const b = this.bodies.get(key);
    if (!b) return null;
    const s = this.screenOf(b);
    return { x: s.x, y: s.y, w: b.w, h: b.h };
  }

  /** A work's transform, as the field writes it. */
  transformOf(key: string): string | null {
    const b = this.bodies.get(key);
    if (!b) return null;
    const s = this.screenOf(b);
    return `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0)`;
  }

  start() {
    if (this.frame || !this.live) return;
    this.last = 0;
    this.frame = requestAnimationFrame(this.tick);
  }

  stop() {
    if (this.frame) cancelAnimationFrame(this.frame);
    this.frame = 0;
    this.press = null;
  }

  /** Leave the view: no input, no writes, until `place` is called again. */
  park() {
    this.stop();
    this.live = false;
    this.stage.classList.remove("is-panning", "is-dragging");
    for (const b of this.order) b.el.classList.remove("is-held");
  }

  /* --------------------------------------------------------- geometry */

  /** The copy of a work's position nearest the screen: x in [-maxW, W - maxW). */
  private screenOf(b: Body) {
    return {
      x: mod(b.x - this.cam.x + this.maxW, this.W) - this.maxW,
      y: mod(b.y - this.cam.y + this.maxH, this.H) - this.maxH,
    };
  }

  /** How far two boxes (plus the gap) overlap across the wrap; 0 on an axis where they don't. */
  private overlap(ax: number, ay: number, aw: number, ah: number, b: Body) {
    const g = FLOAT.gap;
    const dx = near(b.x + b.w / 2 - (ax + aw / 2), this.W);
    const dy = near(b.y + b.h / 2 - (ay + ah / 2), this.H);
    const ox = (aw + b.w) / 2 + g - Math.abs(dx);
    const oy = (ah + b.h) / 2 + g - Math.abs(dy);
    return { ox, oy, dx, dy };
  }

  /* --------------------------------------------------------- placement */

  /** A random spot where the work does not touch any other; the best of many tries if the canvas is crowded. */
  private scatter(b: Body, others: readonly Body[]) {
    let best = { x: 0, y: 0, hit: Infinity };
    for (let i = 0; i < 200; i++) {
      const x = Math.random() * this.W;
      const y = Math.random() * this.H;
      let hit = 0;
      for (const o of others) {
        const { ox, oy } = this.overlap(x, y, b.w, b.h, o);
        if (ox > 0 && oy > 0) hit += ox * oy;
      }
      if (hit < best.hit) best = { x, y, hit };
      if (hit === 0) break;
    }
    b.x = best.x;
    b.y = best.y;
  }

  /* ------------------------------------------------------------- loop */

  private tick = (now: number) => {
    this.frame = requestAnimationFrame(this.tick);
    const dt = this.last ? Math.min(0.05, (now - this.last) / 1000) : 0;
    this.last = now;
    if (this.frozen || !dt) return;
    this.step(dt);
    this.render();
  };

  private step(dt: number) {
    const F = FLOAT;
    const fr = Math.exp(-F.friction * dt);
    const cruise = this.reduce ? 0 : F.cruise;

    for (const b of this.order) {
      if (!b.active || b.held) continue;
      // Drift: a slowly turning heading, pushing towards a cruising speed
      // that friction balances. A thrown work just slows down to it.
      b.heading += (Math.random() - 0.5) * 2 * F.wander * dt;
      const push = cruise * F.friction * dt;
      b.vx = b.vx * fr + Math.cos(b.heading) * push;
      b.vy = b.vy * fr + Math.sin(b.heading) * push;
      b.x = mod(b.x + b.vx * dt, this.W);
      b.y = mod(b.y + b.vy * dt, this.H);
    }

    // A few passes so a crowd of works settles without overlapping.
    for (let pass = 0; pass < 3; pass++) {
      for (let i = 0; i < this.order.length; i++) {
        const a = this.order[i]!;
        if (!a.active) continue;
        for (let j = i + 1; j < this.order.length; j++) {
          const b = this.order[j]!;
          if (b.active) this.collide(a, b);
        }
      }
    }

    // The camera coasts after a fling of the background.
    if (this.press?.kind !== "pan" && (this.cam.vx || this.cam.vy)) {
      const pf = Math.exp(-F.panFriction * dt);
      this.cam.x += this.cam.vx * dt;
      this.cam.y += this.cam.vy * dt;
      this.cam.vx *= pf;
      this.cam.vy *= pf;
      if (Math.hypot(this.cam.vx, this.cam.vy) < 5) this.cam.vx = this.cam.vy = 0;
    }
  }

  /** Two boxes (plus the gap) overlapping: push them apart on the shallower axis and bounce. */
  private collide(a: Body, b: Body) {
    const { ox, oy, dx, dy } = this.overlap(a.x, a.y, a.w, a.h, b);
    if (ox <= 0 || oy <= 0) return;
    // A held work is immovable: it shoves, it is not shoved.
    const ia = a.held ? 0 : 1, ib = b.held ? 0 : 1;
    const sum = ia + ib;
    if (!sum) return;

    // n points from b to a.
    let nx = 0, ny = 0, depth: number;
    if (ox < oy) { nx = dx > 0 ? -1 : 1; depth = ox; }
    else { ny = dy > 0 ? -1 : 1; depth = oy; }
    a.x = mod(a.x + nx * depth * (ia / sum), this.W); a.y = mod(a.y + ny * depth * (ia / sum), this.H);
    b.x = mod(b.x - nx * depth * (ib / sum), this.W); b.y = mod(b.y - ny * depth * (ib / sum), this.H);

    const rv = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
    if (rv < 0) {
      const j = (-(1 + FLOAT.bounce) * rv) / sum;
      a.vx += j * ia * nx; a.vy += j * ia * ny;
      b.vx -= j * ib * nx; b.vy -= j * ib * ny;
      // Set off in the new direction rather than straight back into it.
      if (ia) a.heading = Math.atan2(a.vy, a.vx);
      if (ib) b.heading = Math.atan2(b.vy, b.vx);
    }
  }

  private render() {
    if (!this.live) return;
    for (const b of this.order) {
      const s = this.screenOf(b);
      b.el.style.transform = `translate3d(${s.x.toFixed(1)}px, ${s.y.toFixed(1)}px, 0)`;
    }
  }

  /* ----------------------------------------------------------- input */

  private bodyAt(target: EventTarget | null): Body | null {
    const el = (target as Element | null)?.closest<HTMLElement>("[data-slug]");
    const b = el ? this.bodies.get(el.dataset.slug!) : undefined;
    return b && b.active ? b : null;
  }

  private onDown = (e: PointerEvent) => {
    if (!this.live || this.frozen || this.press || (e.pointerType === "mouse" && e.button !== 0)) return;
    const b = this.bodyAt(e.target);
    const s = [{ x: e.clientX, y: e.clientY, t: e.timeStamp }];
    if (b) {
      const at = this.screenOf(b);
      this.press = {
        kind: "body", id: e.pointerId, body: b,
        ox: e.clientX - at.x, oy: e.clientY - at.y,
        sx: e.clientX, sy: e.clientY, dragging: false, samples: s,
      };
    } else {
      this.cam.vx = this.cam.vy = 0;
      this.press = { kind: "pan", id: e.pointerId, sx: e.clientX, sy: e.clientY, cx: this.cam.x, cy: this.cam.y, samples: s };
      this.stage.classList.add("is-panning");
    }
    // Stop the browser starting its own image drag or text selection.
    e.preventDefault();
  };

  private onMove = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    p.samples.push({ x: e.clientX, y: e.clientY, t: e.timeStamp });
    if (p.samples.length > 8) p.samples.shift();

    if (p.kind === "pan") {
      this.cam.x = p.cx - (e.clientX - p.sx);
      this.cam.y = p.cy - (e.clientY - p.sy);
      return;
    }
    const b = p.body;
    if (!p.dragging) {
      if (Math.hypot(e.clientX - p.sx, e.clientY - p.sy) < FLOAT.tapSlop) return;
      p.dragging = true;
      b.held = true;
      b.el.classList.add("is-held");
      this.stage.classList.add("is-dragging");
    }
    b.x = mod(e.clientX - p.ox + this.cam.x, this.W);
    b.y = mod(e.clientY - p.oy + this.cam.y, this.H);
    // Shoves others with its own speed.
    const v = velocity(p.samples);
    b.vx = v.x; b.vy = v.y;
  };

  private onUp = (e: PointerEvent) => {
    const p = this.press;
    if (!p || e.pointerId !== p.id) return;
    this.press = null;
    const v = velocity(p.samples, e.timeStamp);
    const sp = Math.hypot(v.x, v.y);
    const k = sp > FLOAT.maxThrow ? FLOAT.maxThrow / sp : 1;

    if (p.kind === "pan") {
      this.stage.classList.remove("is-panning");
      this.cam.vx = -v.x * k;
      this.cam.vy = -v.y * k;
      return;
    }
    const b = p.body;
    if (!p.dragging) {
      // A press that never moved is a click: open the work.
      if (e.type === "pointerup") this.onTap(b.key);
      return;
    }
    b.held = false;
    b.el.classList.remove("is-held");
    this.stage.classList.remove("is-dragging");
    b.vx = v.x * k;
    b.vy = v.y * k;
    b.heading = Math.atan2(b.vy, b.vx);
  };

  private onWheel = (e: WheelEvent) => {
    // Only while floating: in the grid the page scrolls as any page does.
    if (!this.live || e.ctrlKey) return; // pinch-zoom stays the browser's
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? window.innerHeight : 1;
    this.cam.vx = this.cam.vy = 0;
    this.cam.x += e.deltaX * unit;
    this.cam.y += e.deltaY * unit;
    this.render();
  };

  private onResize = () => {
    this.render();
  };
}

/** Pointer speed over its last ~100 ms, px/s. A pointer that stopped before letting go throws nothing. */
export function velocity(samples: readonly Sample[], now?: number): { x: number; y: number } {
  const last = samples[samples.length - 1];
  if (!last) return { x: 0, y: 0 };
  let first = last;
  for (let i = samples.length - 1; i >= 0; i--) {
    if (last.t - samples[i]!.t > 100) break;
    first = samples[i]!;
  }
  const dt = (last.t - first.t) / 1000;
  if (dt <= 0 || (now !== undefined && now - last.t > 90)) return { x: 0, y: 0 };
  return { x: (last.x - first.x) / dt, y: (last.y - first.y) / dt };
}
