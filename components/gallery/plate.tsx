"use client";

import { useEffect, useLayoutEffect, useRef } from "react";
import Image from "next/image";
import { gsap } from "gsap";
import type { Artwork, Media } from "@/lib/artwork";

/**
 * The picture in the lightbox: every file of the open work is a frame of a
 * film, apart from the next by a gap, on a reel that turns to bring another
 * one round. Up and over on a wide screen, where the words sit beside the
 * picture; sideways on a phone, where they sit under it and a swipe turns it.
 * All the frames stay mounted, so nothing loads again on the way.
 *
 * Give it `key={art.slug}`: another work is another film.
 */

/* ------------------------------------------------------------- tunables */

export const REEL = {
  /** Between two frames, as a share of the reel's largest frame. */
  gap: 0.16,
  /** Radians the reel turns for one of its largest frames: more is a tighter curl. */
  curl: 0.95,
  /** Eye to picture, in reel radii: less is a stronger perspective. */
  eye: 2.4,
  /** Seconds for one step, and for each further frame a jump passes. */
  step: 0.95,
  more: 0.18,
  /** How far off, in steps, a frame starts to fade and is gone. */
  fade: [0.55, 0.98],
} as const;

/** Must match the breakpoint in gallery.css that puts the words under the picture. */
const NARROW = "(max-width: 899px)";
const PLATE_SIZES = "(max-width: 900px) 92vw, 60vw";
/** ms: how long a step waits for a file that is still loading before it rolls anyway. */
const WAIT = 4000;

const shape = (m: Media) =>
  ({ "--a": (m.width / m.height).toFixed(4), "--w": `${m.width}px` }) as React.CSSProperties;

/** Resolves once a frame of the reel can be drawn, so it never rolls in empty. */
export function fileReady(el: Element | null | undefined): Promise<void> {
  const file = el?.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
  if (!file) return Promise.resolve();
  const drawable = file instanceof HTMLVideoElement
    ? new Promise<void>((done) => {
        if (file.readyState >= 2) { done(); return; }
        file.addEventListener("loadeddata", () => done(), { once: true });
        file.addEventListener("error", () => done(), { once: true });
        file.preload = "auto";
      })
    : file.decode().catch(() => undefined);
  return Promise.race([drawable, new Promise<void>((done) => window.setTimeout(done, WAIT))]);
}

/** Place every frame for the reel turned to `at` (1.5: halfway between the second and the third). */
function turn(frames: readonly HTMLElement[], at: number) {
  const sideways = window.matchMedia(NARROW).matches;
  const size = frames.map((f) => (sideways ? f.offsetWidth : f.offsetHeight));
  const largest = Math.max(...size);
  if (!largest) return;
  const gap = largest * REEL.gap;
  const radius = (largest + gap) / REEL.curl;

  // Where each frame's middle lies along the film, and the point at the front.
  const middle: number[] = [];
  size.forEach((s, i) => middle.push(i ? middle[i - 1]! + (size[i - 1]! + s) / 2 + gap : 0));
  const i = Math.min(Math.floor(at), frames.length - 1);
  const front = middle[i]! + (at - i) * ((middle[i + 1] ?? middle[i]!) - middle[i]!);

  frames.forEach((f, k) => {
    const off = Math.abs(k - at);
    if (off < 0.0005) {
      // At rest: no transform at all, so the picture is as sharp as it gets.
      f.style.transform = "none";
      f.style.opacity = "1";
      f.style.visibility = "visible";
      return;
    }
    const seen = 1 - gsap.utils.clamp(0, 1, (off - REEL.fade[0]) / (REEL.fade[1] - REEL.fade[0]));
    f.style.visibility = seen ? "visible" : "hidden";
    if (!seen) return;
    const angle = (middle[k]! - front) / radius;
    const along = Math.sin(angle) * radius, back = (Math.cos(angle) - 1) * radius;
    f.style.opacity = seen.toFixed(3);
    f.style.transform = `perspective(${radius * REEL.eye}px) ` + (sideways
      ? `translate3d(${along}px, 0, ${back}px) rotateY(${angle}rad)`
      : `translate3d(0, ${along}px, ${back}px) rotateX(${-angle}rad)`);
  });
}

export default function Plate({ art, fi }: { art: Artwork; fi: number }) {
  const rootRef = useRef<HTMLDivElement>(null);
  const reel = useRef({ at: fi });

  const draw = () => {
    const root = rootRef.current;
    if (root) turn([...root.children] as HTMLElement[], reel.current.at);
  };

  useLayoutEffect(() => {
    const r = reel.current, far = Math.abs(fi - r.at);
    if (!far || window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      gsap.killTweensOf(r);
      r.at = fi;
      draw();
      return;
    }
    // Stepping on while it still turns: carry on from there instead of starting up again.
    const moving = gsap.isTweening(r);
    gsap.to(r, {
      at: fi,
      duration: REEL.step + REEL.more * Math.max(0, far - 1),
      ease: moving ? "power3.out" : "power3.inOut",
      overwrite: true,
      onUpdate: draw,
    });
  }, [fi]);

  useEffect(() => {
    const r = reel.current;
    const sizes = new ResizeObserver(draw);
    sizes.observe(rootRef.current!);
    return () => { sizes.disconnect(); gsap.killTweensOf(r); };
  }, []);

  return (
    <div ref={rootRef} className="gal-lightbox-plate">
      {art.media.map((m, i) => (
        <div
          key={m.src}
          className={`gal-lightbox-file${i === fi ? " is-on" : ""}`}
          style={shape(m)}
          inert={i !== fi}
        >
          {m.kind === "image" ? (
            <Image
              src={m.src}
              alt={art.title}
              width={m.width}
              height={m.height}
              sizes={PLATE_SIZES}
              loading="eager"
              fetchPriority={i === fi ? "high" : "low"}
              draggable={false}
            />
          ) : (
            <PlateVideo media={m} on={i === fi} />
          )}
        </div>
      ))}
    </div>
  );
}

/** Plays only while it is the file on show. */
function PlateVideo({ media, on }: { media: Media; on: boolean }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!on) { el.pause(); return; }
    // React does not reflect `muted` as an attribute, which autoplay policies check.
    el.muted = true;
    el.defaultMuted = true;
    el.play().catch(() => undefined);
  }, [on]);
  return (
    <video
      ref={ref}
      src={media.src}
      width={media.width}
      height={media.height}
      controls={on}
      loop
      playsInline
      preload="metadata"
    />
  );
}
