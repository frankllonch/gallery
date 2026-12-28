"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { flushSync } from "react-dom";
import type { Artwork, Media } from "@/lib/artwork";
import { reportWorks } from "@/lib/intro";
import Scramble, { scrambleInto } from "@/components/scramble";
import { BuyBlock, SoldDot, isForSale, isSold, useSold } from "@/components/shop/shop";
import Panel, { DEFAULT_DENSITY, DENSITIES, type MenuState } from "./panel";
import Plate, { fileReady, placeOf, type Left, type Position } from "./plate";
import { FloatField } from "./float";
import { WORLD, World, type ScreenRect } from "./world";
import "./gallery.css";

/**
 * The gallery. Three views of the same tiles, of which the panel offers only
 * the world for now (`VIEWS` in panel.tsx):
 *
 * - World (the default): the works on a globe over an endless ground, to move
 *   about in freely (`world.ts`). A work flies out of it into the lightbox, and
 *   back on closing.
 * - Float: every work drifting on a black canvas bigger than
 *   the screen. They bump into each other and never overlap; you can pick one
 *   up and throw it, drag the background (or scroll) to look around, and
 *   click a work to open it (`float.ts`).
 * - Grid: justified rows that fill the width, ported from the Claudia
 *   Valsells site's /artwork/ page, with three sizes. Also what a browser
 *   without WebGL gets.
 *
 * Switching between the float and the grid flies each work across. The filters
 * (kind, medium, year, for sale) apply to every view; the tiles are never unmounted,
 * a filtered-out work just sinks out, so the float keeps its arrangement.
 *
 * The lightbox, the pointer label and the shop pieces are as before: a work
 * opens over the page blurred behind it, and the arrows step through every
 * file of every work the filters let through, in the sort order. A step
 * slides the next picture in (`plate.tsx`); only a new work's words fade.
 */

/* ------------------------------------------------------------- tunables */

/** ms: the flight into the float or the grid. */
const FLIGHT = 750;
const FLIGHT_EASE = "cubic-bezier(0.22, 1, 0.36, 1)";

/** ms: the plate fading in over the landed tile; must match `.gal-lightbox-plate` under `.is-world` in gallery.css. */
const LAND = 280;
/** ms: how long after a step through the world the URL is written, and between the steps of a held arrow key. */
const SETTLED = 300;
const REPEAT = 200;
/** Must match `.gal-lightbox`'s opacity transition in gallery.css. */
const CLOSE = 620;
const SWIPE = 48;
/** Leading tiles to load eagerly — the first screen or so at the default density. */
const EAGER = 12;
/**
 * The most a justified row grows past its tiles' starting size. A row only
 * wraps when the next tile would not fit, so the slack it spreads is at most
 * one tile wide; simulated across the densities and widths, rows stay under
 * this at every desktop size.
 */
const ROW_GROWTH = 1.75;
/** What can take focus inside the lightbox, for the Tab trap. */
const FOCUSABLE = 'button:not([disabled]), [href], video[controls], [tabindex]:not([tabindex="-1"])';

/**
 * The width to tell the browser a tile will be: its starting size at the
 * current density, times the most a row grows. A fixed `33vw` asked for a
 * 1920px cut of every 200px tile at Small on a 2x screen. On a phone every row
 * holds one tile, so there it is the viewport.
 */
const tileSizes = (aspect: number, unit: number) =>
  `(max-width: 599px) 100vw, ${Math.round(aspect * unit * ROW_GROWTH)}px`;

const isPlainClick = (e: React.MouseEvent) =>
  !e.metaKey && !e.ctrlKey && !e.shiftKey && !e.altKey && e.button === 0;

// React does not reflect `muted` as an attribute on first render, which is
// what autoplay policies check; set it on the node itself.
const mute = (el: HTMLVideoElement | null) => {
  if (el) { el.muted = true; el.defaultMuted = true; }
};

/** `#slug` or `#slug:n` — the URL a work is open at — as a work and a file. */
const parseHash = (): { slug: string; fi: number } | null => {
  const m = /^#([a-z0-9-]+)(?::(\d+))?$/.exec(location.hash);
  return m ? { slug: m[1]!, fi: m[2] ? Math.max(0, Number(m[2]) - 1) : 0 } : null;
};

/**
 * Every history write goes through here. WebKit throws past 100 writes in
 * 30 s (Chrome silently drops them); a lost hash is harmless, the next settled
 * step rewrites it, but a throw mid-step would leave the lightbox half moved.
 *
 * The state is a plain object on purpose. Next patches push/replaceState: an
 * entry without its own markers gets them copied in and the router's URL is
 * synced to ours, whereas an entry that already carries them is written as
 * is — and the router, still believing the page sits at /gallery, would put
 * that URL back the next time anything (a link prefetch, say) updates it.
 */
const writeHistory = (method: "pushState" | "replaceState", state: object, url: string) => {
  try {
    history[method](state, "", url);
  } catch {
    /* throttled */
  }
};

/* ------------------------------------------------------------ component */

export default function Gallery({ items }: { items: readonly Artwork[] }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLDivElement>(null);
  const labelRef = useRef<HTMLDivElement>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<FloatField | null>(null);
  const worldRef = useRef<World | null>(null);
  /** The same, for the panel, once it exists. */
  const [world, setWorld] = useState<World | null>(null);
  const tileEls = useRef(new Map<string, HTMLElement>());
  /** Where each tile was on screen just before the view changed, for the flight. */
  const flipFrom = useRef<Map<string, ScreenRect> | null>(null);
  const onTapRef = useRef<(slug: string) => void>(() => undefined);

  const [menu, setMenu] = useState<MenuState>({
    view: "world", kind: "all", medium: "all", year: null, avail: "all", sort: "new", density: DEFAULT_DENSITY,
  });
  const { view, kind, medium, year, avail, sort, density } = menu;
  const sold = useSold();
  const [hasCursor, setHasCursor] = useState(false);
  /** Whether the animations run. Off when the system asks for less motion. */
  const [motion, setMotion] = useState(true);
  const [ready, setReady] = useState(false);

  const years = useMemo(
    () => [...new Set(items.map((a) => a.year).filter((y): y is number => typeof y === "number"))].sort((a, b) => b - a),
    [items],
  );

  /** The works the filters let through, in the sort order. Everything below indexes into this. */
  const visible = useMemo(() => {
    const list = items
      .map((a, i) => ({ a, i }))
      .filter(({ a }) =>
        (kind === "all" || a.type === kind) &&
        (medium === "all" || a.medium === medium) &&
        (year === null || a.year === year) &&
        (avail === "all" || (avail === "sale" ? isForSale(a, sold) : !isForSale(a, sold))));
    // Undated works go last either way; ties keep the order of artwork.json.
    const y = (a: Artwork) => a.year ?? (sort === "new" ? -Infinity : Infinity);
    list.sort((p, q) => (sort === "new" ? y(q.a) - y(p.a) : y(p.a) - y(q.a)) || p.i - q.i);
    return list.map(({ a }) => a);
  }, [items, kind, medium, year, avail, sort, sold]);
  const indexOf = useMemo(() => new Map(visible.map((a, i) => [a.slug, i])), [visible]);
  /** Every file of every visible work, in reading order — what the arrows step through. */
  const seq = useMemo<Position[]>(
    () => visible.flatMap((a, ai) => a.media.map((_, fi) => ({ ai, fi }))),
    [visible],
  );
  const firstOf = useCallback((ai: number) => seq.findIndex((p) => p.ai === ai), [seq]);

  /* lightbox state: `shown` is what the plate draws, and lags `target` until its picture is there */
  const [mounted, setMounted] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  /** The file a step is waiting for. */
  const [coming, setComing] = useState(-1);
  /** The last few files left, still sliding out. */
  const [trail, setTrail] = useState<readonly Left[]>([]);
  const [stripAt, setStripAt] = useState(0);
  /** `trail`, for the handlers. */
  const leaving = useRef<readonly Left[]>([]);
  /** The last step was to another work. */
  const [crossing, setCrossing] = useState(false);
  const [shown, setShown] = useState(0);
  const target = useRef(0);
  /** `shown`, for the handlers. */
  const onPlate = useRef(0);
  const ticket = useRef(0);
  const teardown = useRef(0);
  const shownRef = useRef(false);
  /**
   * A work is on its way between the world and the lightbox: the plate stays
   * hidden, because the tile itself is what is seen flying.
   */
  const [flying, setFlying] = useState(false);
  const flight = useRef<{ slug: string } | null>(null);
  /** Goes up with every step taken through the world, and whether one is being taken. */
  const [leg, setLeg] = useState(0);
  const [travelling, setTravelling] = useState(false);
  const legAt = useRef(0);
  /** The tile to hand focus back to once the page is live again. */
  const restoreTo = useRef("");

  const unit = DENSITIES[density]!.unit;

  useEffect(() => {
    setMotion(!window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }, []);

  /* ------------------------------------------------- views and filters */

  const rectsOf = (slugs: Iterable<string>) => {
    const out = new Map<string, ScreenRect>();
    for (const s of slugs) {
      const el = tileEls.current.get(s);
      if (!el) continue;
      const r = el.getBoundingClientRect();
      out.set(s, { left: r.left, top: r.top, width: r.width, height: r.height });
    }
    return out;
  };

  const set = (patch: Partial<MenuState>) => {
    // The world rearranges itself around a filter. The float cannot, so there they take you to the grid.
    if (view === "float" && (patch.kind !== undefined || patch.medium !== undefined || patch.year !== undefined || patch.avail !== undefined || patch.sort !== undefined)) {
      patch = { ...patch, view: "grid" };
    }
    if (patch.view && patch.view !== view) {
      // Note where every visible work is now; the layout effect flies them from here. The world comes and goes at once.
      flipFrom.current = view === "world" || patch.view === "world" ? null : rectsOf(visible.map((a) => a.slug));
      if (view === "float") fieldRef.current?.park();
      if (view === "world") worldRef.current?.park();
    }
    setMenu((m) => ({ ...m, ...patch }));
  };

  // The field lives as long as the page (made in the layout effect below, which
  // runs first); the view decides whether it runs.
  useEffect(() => () => {
    fieldRef.current?.destroy(); fieldRef.current = null;
    worldRef.current?.destroy(); worldRef.current = null;
  }, []);

  const activeKeys = useMemo(() => new Set(visible.map((a) => a.slug)), [visible]);

  /** The works that are in the world, in order, as it wants them. */
  const worldItems = () => visible.flatMap((a) => {
    const el = tileEls.current.get(a.slug);
    return el ? [{ key: a.slug, el, aspect: a.cover.width / a.cover.height }] : [];
  });
  const inWorld = useRef("");
  const onHoverRef = useRef<(el: HTMLElement | null) => void>(() => undefined);

  useLayoutEffect(() => {
    const stage = stageRef.current, field = gridRef.current;
    if (!stage || !field) return;
    const first = flipFrom.current;
    flipFrom.current = null;
    const html = document.documentElement;
    const slugs = [...activeKeys];

    if (view === "world") {
      html.classList.add("gal-floating");
      window.scrollTo(0, 0);
      const made = worldRef.current ??= new World(stage, field, (slug) => onTapRef.current(slug), (el) => onHoverRef.current(el));
      if (!made.ok) {
        // No WebGL here: the grid shows the same works.
        made.destroy();
        worldRef.current = null;
        reportWorks(1, 1); // there is nothing for the intro to wait for
        setMenu((m) => ({ ...m, view: "grid" }));
        return;
      }
      setWorld(made);
      field.style.transform = "";
      inWorld.current = slugs.join();
      made.place(worldItems());
      setReady(true);
      return;
    }

    if (view === "float") {
      const float = fieldRef.current ??= new FloatField(stage, field, (slug) => onTapRef.current(slug));
      html.classList.add("gal-floating");
      window.scrollTo(0, 0);
      float.place(
        items.flatMap((a) => {
          const el = tileEls.current.get(a.slug);
          return el ? [{ key: a.slug, el, aspect: a.cover.width / a.cover.height }] : [];
        }),
        activeKeys,
      );
      setReady(true);
      float.start();
      if (!first || !motion) return;
      // From another view: each work flies from where it was to its place on the canvas.
      float.freeze(true);
      const stageBox = stage.getBoundingClientRect();
      for (const s of slugs) {
        const f = first.get(s), el = tileEls.current.get(s), to = float.transformOf(s), at = float.screenRect(s);
        if (!f || !el || !to || !at) continue;
        el.animate(
          [
            { transform: `translate3d(${f.left - stageBox.left}px, ${f.top - stageBox.top}px, 0) scale(${f.width / at.w})`, opacity: 1 },
            { transform: to, opacity: 1 },
          ],
          { duration: FLIGHT, easing: FLIGHT_EASE },
        );
      }
      const t = window.setTimeout(() => float.freeze(false), FLIGHT);
      return () => window.clearTimeout(t);
    }

    // Grid: the page scrolls again and the tiles go back into the flow.
    html.classList.remove("gal-floating");
    field.style.transform = "";
    for (const el of tileEls.current.values()) el.style.transform = "";
    window.scrollTo(0, 0);
    if (!first || !motion) return;
    const last = rectsOf(slugs);
    for (const s of slugs) {
      const f = first.get(s), l = last.get(s), el = tileEls.current.get(s);
      if (!f || !l || !el || !l.width) continue;
      el.animate(
        [
          { transform: `translate3d(${f.left - l.left}px, ${f.top - l.top}px, 0) scale(${f.width / l.width})`, opacity: 1 },
          { transform: "none", opacity: 1 },
        ],
        { duration: FLIGHT, easing: FLIGHT_EASE },
      );
    }
  // Only a change of view (or the first render) re-places the works.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [view]);

  // A filter change: in the float the filtered-out works sink and stop colliding.
  // The globe is made of the works that are let through, so they move to their new places on it.
  useEffect(() => {
    fieldRef.current?.setActive(activeKeys);
    const keys = [...activeKeys].join();
    if (view !== "world" || inWorld.current === keys) return;
    inWorld.current = keys;
    worldRef.current?.place(worldItems());
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeKeys, view]);

  // The field only moves while it is the view and nothing is open over it.
  useEffect(() => {
    const field = fieldRef.current;
    if (!field || view !== "float") return;
    if (mounted) field.stop();
    else field.start();
  }, [mounted, view]);

  // Leaving the page: the scroll lock must not outlive it.
  useEffect(() => () => document.documentElement.classList.remove("gal-floating"), []);

  /* ------------------------------------------------- video tiles */

  // Animations play only while on screen: a muted loop costs decode time
  // whether or not anyone can see it. While a work is open the page is
  // blurred behind it, so everything pauses; reconnecting the observer on
  // close replays its initial callbacks and resumes whatever is in view. In
  // the float the stage clips the canvas, so "on screen" is what the camera sees.
  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    const videos = [...root.querySelectorAll<HTMLVideoElement>(".gal-tile video")];
    if (!videos.length) return;
    // The world plays its own: the ones in sight.
    if (view === "world") return;
    if (mounted || !motion) {
      for (const v of videos) v.pause();
      return;
    }

    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          const v = e.target as HTMLVideoElement;
          const out = v.closest(".is-out");
          if (!out && e.isIntersecting && e.intersectionRatio >= 0.25) void v.play().catch(() => undefined);
          else v.pause();
        }
      },
      { threshold: [0, 0.25] },
    );
    for (const v of videos) io.observe(v);
    return () => io.disconnect();
  }, [visible, mounted, motion, view]);

  /* ----------------------------------------------------------- cursor */

  useEffect(() => {
    const cursor = cursorRef.current;
    const label = labelRef.current;
    const fine = window.matchMedia("(hover: hover) and (pointer: fine)");
    if (!cursor || !label || !fine.matches) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");

    // Only now is it safe to take the arrow away over a tile: without this a
    // browser that never runs the script would leave people with no pointer.
    setHasCursor(true);

    let targetX = 0, targetY = 0, x = 0, y = 0;
    let active = false;
    let named = "";
    let frame = 0;
    let placed = false;

    const tick = () => {
      // Lerp toward the pointer; the lag is what gives it weight.
      const ease = reduce.matches ? 1 : 0.2;
      x += (targetX - x) * ease;
      y += (targetY - y) * ease;
      cursor.classList.toggle("is-low", y > window.innerHeight - 64);
      cursor.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
      frame = Math.abs(targetX - x) > 0.1 || Math.abs(targetY - y) > 0.1 || active
        ? requestAnimationFrame(tick)
        : 0;
    };

    /** Name the work under the pointer, or nothing. */
    const name = (usable: HTMLElement | null) => {
      const title = usable?.dataset.title ?? "";
      if (usable && title) {
        const year = usable.dataset.year;
        const text = year ? `${title}, ${year}` : title;
        // Landing on a work: its name scrambles into place.
        if (!active || text !== named) { named = text; scrambleInto(label, text); }
        if (!active) { active = true; cursor.classList.add("is-visible"); }
        // Snap rather than trail while it is standing in for the pointer.
        x = targetX; y = targetY;
      } else if (active) {
        active = false;
        cursor.classList.remove("is-visible");
      }
      if (!frame) frame = requestAnimationFrame(tick);
    };
    // The world says itself what is under the pointer.
    onHoverRef.current = name;

    const onMove = (event: PointerEvent) => {
      if (event.pointerType !== "mouse") return;
      targetX = event.clientX;
      targetY = event.clientY;
      // Start where the pointer already is, or the label swoops in from 0,0.
      if (!placed) { placed = true; x = targetX; y = targetY; }

      if (worldRef.current?.painted) {
        if (active) { x = targetX; y = targetY; }
        if (!frame) frame = requestAnimationFrame(tick);
        return;
      }
      name((event.target as Element | null)?.closest<HTMLElement>(".gal-tile") ?? null);
    };
    const onLeave = () => { active = false; cursor.classList.remove("is-visible"); };

    document.addEventListener("pointermove", onMove, { passive: true });
    document.addEventListener("pointerleave", onLeave);
    return () => {
      document.removeEventListener("pointermove", onMove);
      document.removeEventListener("pointerleave", onLeave);
      if (frame) cancelAnimationFrame(frame);
      setHasCursor(false);
    };
  }, []);

  /* --------------------------------------------------------- lightbox */

  const hashFor = (i: number) => {
    const p = seq[i];
    if (!p) return "";
    const slug = visible[p.ai]!.slug;
    return `#${p.fi ? `${slug}:${p.fi + 1}` : slug}`;
  };

  /** The picture or video in the lightbox. */
  const plateMedia = () =>
    boxRef.current?.querySelector<HTMLImageElement | HTMLVideoElement>(".gal-lightbox-file.is-on img, .gal-lightbox-file.is-on video") ?? null;

  /** Where a work's tile covers the plate: the plate itself, at the cover's proportions. */
  const plateRect = (slug: string): ScreenRect | null => {
    // The frame, not the picture in it, which may be mid-slide.
    const r = boxRef.current?.querySelector(".gal-lightbox-frame")?.getBoundingClientRect();
    const cover = visible[indexOf.get(slug) ?? -1]?.cover;
    if (!r || !r.height || !cover) return null;
    const width = r.height * (cover.width / cover.height);
    return { left: r.left + (r.width - width) / 2, top: r.top, width, height: r.height };
  };

  /** Swap the landed tile for the plate, now showing the same thing in the same place. */
  const land = () => {
    flight.current = null;
    setFlying(false);
    setTravelling(false);
    // The plate fades in over the tile, which only looks like it sharpening.
    window.setTimeout(() => {
      if (shownRef.current && !flight.current) worldRef.current?.handOver();
    }, LAND);
  };

  // The lightbox is laid out: send the work from the world to its place in it.
  useLayoutEffect(() => {
    const f = flight.current;
    if (!f || !flying || !shownRef.current) return;
    const rect = plateRect(f.slug), el = plateMedia();
    if (!rect || !el) { land(); return; }
    worldRef.current?.open(f.slug, rect, () => {
      // Landed; but the full-size file may still be on its way.
      const go = () => { if (flight.current === f) land(); };
      const slow = window.setTimeout(go, 4000);
      const ready = () => { window.clearTimeout(slow); go(); };
      if (el instanceof HTMLVideoElement) {
        const cue = () => {
          // Go on from the frame the tile stopped at.
          const at = tileEls.current.get(f.slug)?.querySelector("video")?.currentTime ?? 0;
          el.addEventListener("seeked", ready, { once: true });
          el.currentTime = at;
        };
        if (el.readyState >= 2) cue();
        else el.addEventListener("loadeddata", cue, { once: true });
      } else {
        el.decode().then(ready, ready);
      }
    });
  // `open` sets the flight and mounts the plate in one go, `show` sends it on; nothing else may restart it.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [flying, mounted, leg]);

  const show = useCallback((index: number, animate: boolean) => {
    if (!seq.length) return;
    const wrapped = ((index % seq.length) + seq.length) % seq.length;
    if (wrapped === target.current && animate) return;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const from = seq[target.current];
    target.current = wrapped;

    const mine = ++ticket.current;
    // In the world the way to another work is through it (world.ts): the open
    // one goes home, you travel, and the next comes up. The plate waits hidden,
    // already holding the file; stepping on along the way only changes where to.
    if (view === "world" && animate && !reduce && from && (flight.current || from.ai !== seq[wrapped]!.ai)) {
      const slug = visible[seq[wrapped]!.ai]!.slug;
      if (!flight.current) {
        const video = plateMedia();
        worldRef.current?.leave(plateRect(visible[from.ai]!.slug), from.fi === 0 && video instanceof HTMLVideoElement ? video : undefined);
      }
      flight.current = { slug };
      leaving.current = [];
      setTrail([]);
      setStripAt(0);
      setCrossing(false);
      setComing(-1);
      onPlate.current = wrapped;
      setShown(wrapped);
      setFlying(true);
      if (from.ai !== seq[wrapped]!.ai) setTravelling(true);
      setLeg((n) => n + 1);
      window.setTimeout(() => {
        if (mine === ticket.current && shownRef.current) writeHistory("replaceState", { gal: true }, hashFor(wrapped));
      }, SETTLED);
      return;
    }
    // The URL is written once a step has settled, not once per keypress: a
    // held arrow key repeats at ~30 Hz, well past what WebKit allows.
    const settle = () => {
      const from = onPlate.current;
      if (!animate) { leaving.current = []; setStripAt(0); }
      else if (from !== wrapped) {
        const step = placeOf(seq, from, leaving.current, wrapped);
        setStripAt((at) => at + step);
        leaving.current = [{ i: from, off: 0 }, ...leaving.current]
          .filter((l) => l.i !== wrapped)
          .map((l) => ({ i: l.i, off: l.off - step }))
          .filter((l, k, all) => all.findIndex((o) => o.i === l.i) === k)
          .slice(0, 4);
      }
      setTrail(leaving.current);
      setCrossing(animate && seq[from]?.ai !== seq[wrapped]!.ai);
      onPlate.current = wrapped;
      setShown(wrapped);
      const hash = hashFor(wrapped);
      if (location.hash !== hash) writeHistory("replaceState", { gal: true }, hash);
    };
    if (!animate || reduce) { settle(); return; }
    // On the strip at once, just out of sight, so that it loads; it slides in
    // when it can be drawn. A newer step takes a new ticket and this one
    // lapses instead of racing it.
    flushSync(() => setComing(wrapped));
    const file = boxRef.current?.querySelector(`[data-file="${wrapped}"]`);
    void fileReady(file).then(() => {
      if (mine === ticket.current && shownRef.current) settle();
      else if (onPlate.current !== wrapped) file?.querySelector("video")?.pause();
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq, visible, view]);

  /**
   * Open a work at one of its files. `push` adds the lightbox's own history
   * entry, so Back closes it; it is false only when the entry already exists,
   * i.e. when Forward brought it back.
   */
  const open = useCallback((ai: number, fi = 0, push = true) => {
    const i = firstOf(ai);
    if (i < 0) return;
    const at = i + Math.min(Math.max(fi, 0), visible[ai]!.media.length - 1);
    // A close still counting down belongs to the work that was on screen
    // before this one, and would otherwise empty the plate under it.
    window.clearTimeout(teardown.current);
    shownRef.current = true;
    if (view === "world") {
      flight.current = { slug: visible[ai]!.slug };
      setFlying(true);
    }
    setTravelling(false);
    setComing(-1);
    setMounted(true);
    document.documentElement.classList.add("gal-locked");
    target.current = -1;
    // The entry goes in before the hash is written, so it is the lightbox's
    // own entry that carries the work and the one beneath stays as it was.
    if (push) writeHistory("pushState", { gal: true }, hashFor(at));
    show(at, false);
    // Opened on the next frame so the fade has a value to start from.
    requestAnimationFrame(() => { if (shownRef.current) setIsOpen(true); });
    // Focus the dialog itself, not an arrow: a focused button draws a ring,
    // which read as the arrow being highlighted for no reason.
    requestAnimationFrame(() => boxRef.current?.focus({ preventScroll: true }));
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [firstOf, show, visible, view]);

  const close = useCallback((restore: boolean) => {
    if (!shownRef.current) return;
    shownRef.current = false;
    if (view === "world") {
      // Still on its way in: turn round. Otherwise the plate's work flies home.
      const inbound = flight.current;
      flight.current = null;
      const p = seq[target.current];
      const slug = inbound?.slug ?? (p ? visible[p.ai]!.slug : "");
      const video = plateMedia(), tile = tileEls.current.get(slug)?.querySelector("video");
      if (!inbound && tile && p?.fi === 0 && video instanceof HTMLVideoElement) tile.currentTime = video.currentTime;
      worldRef.current?.close(slug, inbound ? null : plateRect(slug), p?.fi === 0 && !inbound && video instanceof HTMLVideoElement ? video : undefined);
      setFlying(true);
    }
    ticket.current++;
    window.clearTimeout(teardown.current);
    setIsOpen(false);
    document.documentElement.classList.remove("gal-locked");
    // Held until the fade has finished, or the painting vanishes mid-close.
    teardown.current = window.setTimeout(() => { setMounted(false); setFlying(false); }, view === "world" ? WORLD.dive + 80 : CLOSE);
    // Escape and Close leave history as they found it: the lightbox's entry
    // goes, and the popstate that follows finds nothing open and does nothing.
    if (restore) history.back();
    // The grid is inert until the dialog has gone; focus returns to the tile
    // once it is live again (the effect on `isOpen` below).
    const p = seq[target.current];
    restoreTo.current = (p && visible[p.ai]?.slug) ?? "";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seq, visible, view]);

  useEffect(() => {
    if (isOpen || !restoreTo.current) return;
    const slug = restoreTo.current;
    restoreTo.current = "";
    // In the world the work is mid-flight: no focus ring round it (the next Tab brings it back).
    const quiet: FocusOptions & { focusVisible?: boolean } = { preventScroll: true };
    if (view === "world") quiet.focusVisible = false;
    gridRef.current?.querySelector<HTMLElement>(`[data-slug="${CSS.escape(slug)}"]`)?.focus(quiet);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  useEffect(() => {
    // The dialog is modal: Tab cycles inside it. The grid and controls under
    // the veil are `inert` as well, but the top bar sits above the lightbox
    // and only this keeps the keyboard off it while a work is open.
    const trapTab = (e: KeyboardEvent) => {
      const box = boxRef.current;
      if (!box) return;
      const focusable = [...box.querySelectorAll<HTMLElement>(FOCUSABLE)]
        .filter((el) => el.getClientRects().length > 0);
      if (!focusable.length) { e.preventDefault(); return; }
      const first = focusable[0]!, last = focusable[focusable.length - 1]!;
      const active = document.activeElement;
      const inside = active instanceof HTMLElement && active !== box && box.contains(active);
      if (e.shiftKey ? !inside || active === first : !inside || active === last) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      }
    };
    const onKey = (e: KeyboardEvent) => {
      if (!shownRef.current) return;
      if (e.key === "Escape") { close(true); return; }
      if (e.key === "Tab") { trapTab(e); return; }
      // A focused <video controls> owns the arrows — they seek — not the gallery.
      if (e.target instanceof HTMLVideoElement) return;
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      // Held down, it goes through the world at a pace one can follow.
      if (view === "world" && e.repeat && e.timeStamp - legAt.current < REPEAT) return;
      legAt.current = e.timeStamp;
      if (e.key === "ArrowLeft") show(target.current - 1, true);
      else show(target.current + 1, true);
    };
    const onPop = () => {
      if (shownRef.current) { close(false); return; }
      // Forward, back onto a work's entry: reopen it without adding another.
      const h = parseHash();
      const ai = h ? visible.findIndex((a) => a.slug === h.slug) : -1;
      if (ai >= 0) open(ai, h!.fi, false);
    };
    document.addEventListener("keydown", onKey);
    window.addEventListener("popstate", onPop);
    return () => {
      document.removeEventListener("keydown", onKey);
      window.removeEventListener("popstate", onPop);
    };
  }, [close, show, open, visible, view]);

  // Unmount only: a close still counting down must not outlive the page, and
  // the lock must not either. (Kept apart from the listeners above, whose
  // effect re-runs on every filter change.)
  useEffect(() => () => {
    window.clearTimeout(teardown.current);
    document.documentElement.classList.remove("gal-locked");
  }, []);

  // Arriving with a work in the URL — the tiles' own links, or a shared one —
  // opens it. The hash is first cleared off the entry we arrived on, so that
  // this open is like any other: its own entry on top, Back to close.
  useEffect(() => {
    const h = parseHash();
    const ai = h ? visible.findIndex((a) => a.slug === h.slug) : -1;
    if (ai < 0) return;
    // A moment later, once Next has patched the history calls (its own effects
    // run after this one): an entry written before that lacks its markers, and
    // coming Back to one makes Next reload the page.
    const t = window.setTimeout(() => {
      writeHistory("replaceState", {}, location.pathname + location.search);
      open(ai, h!.fi);
    }, 0);
    return () => window.clearTimeout(t);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Swipe between files on touch — unless the drag began on the plate's
  // video, where it is a scrub on its native controls.
  const touch = useRef({ x: 0, y: 0, onVideo: false });
  const onTouchStart = (e: React.TouchEvent) => {
    const t = e.changedTouches[0]!;
    touch.current = { x: t.clientX, y: t.clientY, onVideo: e.target instanceof HTMLVideoElement };
  };
  const onTouchEnd = (e: React.TouchEvent) => {
    if (touch.current.onVideo) return;
    const dx = e.changedTouches[0]!.clientX - touch.current.x;
    const dy = e.changedTouches[0]!.clientY - touch.current.y;
    if (Math.abs(dx) > SWIPE && Math.abs(dx) > Math.abs(dy)) show(target.current + (dx < 0 ? 1 : -1), true);
  };


  onTapRef.current = (slug) => {
    const i = indexOf.get(slug);
    if (i !== undefined) open(i);
  };

  /* ----------------------------------------------------------- render */

  const pos = seq[shown] ?? seq[0];
  const art = pos ? visible[pos.ai] : undefined;
  const sizeUnit = Math.max(unit, 300);

  return (
    <div ref={rootRef} className={`gal is-${view}${hasCursor ? " has-cursor" : ""}`}>
      <h1 className="sr-only">Gallery</h1>
      {/* Without scripting there is no world: show the works as a plain grid. */}
      <noscript>
        <style>{`.gal-stage{position:static!important;height:auto!important;overflow:visible!important}.gal .gal-field{position:static!important;opacity:1!important;display:flex;flex-wrap:wrap;gap:2rem;padding:7rem 2rem 2rem}.gal .gal-tile{position:relative!important;height:auto!important}`}</style>
      </noscript>

      <Panel
        {...menu}
        years={years}
        shown={visible.length}
        total={items.length}
        inert={isOpen}
        world={world}
        set={set}
      />

      <div ref={stageRef} className="gal-stage" inert={isOpen}>
        <div
          ref={gridRef}
          className={`gal-field${ready ? " is-ready" : ""}`}
          style={{ "--gal-unit": `${unit}px` } as React.CSSProperties}
        >
          {items.map((a, i) => {
            const aspect = a.cover.width / a.cover.height;
            const at = indexOf.get(a.slug);
            return (
              <a
                key={a.slug}
                ref={(el) => { if (el) tileEls.current.set(a.slug, el); else tileEls.current.delete(a.slug); }}
                id={a.slug}
                className={`gal-tile${at === undefined ? " is-out" : ""}`}
                href={`#${a.slug}`}
                tabIndex={at === undefined ? -1 : undefined}
                aria-hidden={at === undefined || undefined}
                style={{ "--a": aspect.toFixed(4), order: at ?? 0 } as React.CSSProperties}
                data-title={a.title}
                data-year={a.year ?? ""}
                data-slug={a.slug}
                draggable={false}
                aria-label={`${a.title}${a.year ? `, ${a.year}` : ""}${a.type === "animation" ? " (animation)" : ""}${a.media.length > 1 ? `, ${a.media.length} files` : ""}${a.sale ? (isSold(a, sold) ? ", sold" : ", for sale") : ""}`}
                onClick={(e) => {
                  // Modified clicks mean "open this elsewhere": leave them to the browser.
                  if (!isPlainClick(e) || at === undefined) return;
                  e.preventDefault();
                  // Off the grid a pointer click is the field's to judge (a
                  // drag is not a click); the keyboard's Enter opens it here.
                  if (view !== "grid" && e.detail !== 0) return;
                  open(at);
                }}
              >
                <TileMedia media={a.cover} alt={a.title} eager={i < EAGER} sizes={tileSizes(aspect, sizeUnit)} />
                <SoldDot art={a} sold={sold} />
              </a>
            );
          })}
          {/* Soaks up the last row's free space, so two stragglers do not grow to
              fill a line meant for four. */}
          <div className="gal-grid-tail" aria-hidden="true" />
        </div>
      </div>

      {visible.length === 0 && (
        <div className="gal-empty">
          <div><Scramble text={avail === "sale" ? "Nothing for sale right now." : "Nothing here with these filters."} /></div>
        </div>
      )}

      {/* Over a painting the pointer becomes its name. Decoration, never the only
          way to learn what a work is: the same title is the tile's accessible name. */}
      <div ref={cursorRef} className="gal-cursor" aria-hidden="true">
        <div ref={labelRef} className="gal-cursor-label" />
      </div>

      {mounted && pos && art && (
        <div
          ref={boxRef}
          tabIndex={-1}
          className={`gal-lightbox${isOpen ? " is-open" : ""}${flying ? " is-flying" : ""}${travelling ? " is-travelling" : ""}`}
          role="dialog"
          aria-modal="true"
          aria-label={art.title}
          onTouchStart={onTouchStart}
          onTouchEnd={onTouchEnd}
        >
          <div className="gal-lightbox-veil" onClick={() => close(true)} />
          <button type="button" className="gal-lightbox-close" onClick={() => close(true)}><Scramble text="Close" /></button>
          <button type="button" className="gal-lightbox-nav gal-lightbox-prev" aria-label="Previous" onClick={() => show(target.current - 1, true)}>←</button>

          <Plate works={visible} seq={seq} shown={seq[shown] ? shown : 0} coming={coming} trail={trail} at={stripAt} crossing={crossing} alone={flying} />

          <div className="gal-lightbox-caption">
            {/* Keyed on the work: its words fade in, and stay put between its files. */}
            <div key={art.slug} className="gal-lightbox-words">
              <div className="gal-lightbox-title"><Scramble text={`${art.title}${art.year ? `, ${art.year}` : ""}`} /></div>
              {art.description && <div className="gal-lightbox-desc"><Scramble text={art.description} /></div>}
              {art.size && <div className="gal-lightbox-meta"><div><Scramble text={art.size} /></div></div>}
              <BuyBlock art={art} sold={sold} />
              {art.media.length > 1 && (
                <div className="gal-lightbox-thumbs" role="group" aria-label="Files of this work">
                  {art.media.map((m, fi) => (
                    <button
                      key={m.src}
                      type="button"
                      className={`gal-lightbox-thumb${fi === pos.fi ? " is-active" : ""}`}
                      aria-label={`${m.kind === "video" ? "Video" : "Photo"} ${fi + 1} of ${art.media.length}`}
                      aria-pressed={fi === pos.fi}
                      onClick={() => show(firstOf(pos.ai) + fi, true)}
                    >
                      {m.kind === "image"
                        ? <Image src={m.src} alt="" width={m.width} height={m.height} sizes="48px" />
                        // `#t=` makes WebKit paint a first frame it would otherwise leave black.
                        : <video src={`${m.src}#t=0.001`} muted playsInline preload="metadata" ref={mute} />}
                    </button>
                  ))}
                </div>
              )}
              <div className="gal-lightbox-count">
                <Scramble text={`${pos.ai + 1} of ${visible.length}${art.media.length > 1 ? ` · ${pos.fi + 1} / ${art.media.length}` : ""}`} />
              </div>
            </div>
          </div>

          {/* Spoken when the work changes; outside the caption so the fade does not swallow it. */}
          <div className="sr-only" role="status" aria-live="polite" aria-atomic="true">
            {art.title}{art.year ? `, ${art.year}` : ""}, {pos.ai + 1} of {visible.length}
            {art.media.length > 1 ? `, file ${pos.fi + 1} of ${art.media.length}` : ""}
          </div>

          <button type="button" className="gal-lightbox-nav gal-lightbox-next" aria-label="Next" onClick={() => show(target.current + 1, true)}>→</button>
        </div>
      )}
    </div>
  );
}

function TileMedia({ media, alt, eager, sizes }: { media: Media; alt: string; eager: boolean; sizes: string }) {
  if (media.kind === "image") {
    return (
      <Image
        src={media.src}
        alt={alt}
        width={media.width}
        height={media.height}
        sizes={sizes}
        priority={eager}
        draggable={false}
      />
    );
  }
  // The tile's <a> already names the work; `#t=` gets WebKit to paint a first
  // frame even when the loop never starts (motion off).
  return (
    <video
      src={`${media.src}#t=0.001`}
      width={media.width}
      height={media.height}
      loop
      playsInline
      preload="metadata"
      aria-hidden="true"
      ref={mute}
    />
  );
}
