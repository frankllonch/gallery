"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import type { Artwork, Media } from "@/lib/artwork";

/**
 * The picture in the lightbox: one frame, the shape of the file on show, over
 * a strip of files side by side. The motion is the bonneflips shop's: a step
 * slides the strip while the frame takes the next file's shape. Going to
 * another work is the same slide, only the two change places first and the
 * frame reshapes after (`is-crossing`). Times are in gallery.css.
 */

export interface Position { ai: number; fi: number }

const PLATE_SIZES = "(max-width: 900px) 92vw, 60vw";
/** ms: the longest a step waits for its picture or film, with the last one still up. */
const PATIENCE = { image: 4000, video: 1500 } as const;

/** Resolves once a file on the strip can be drawn, so nothing blank ever slides in. */
export function fileReady(el: Element | null | undefined): Promise<void> {
  const file = el?.querySelector<HTMLImageElement | HTMLVideoElement>("img, video");
  if (!file) return Promise.resolve();
  const video = file instanceof HTMLVideoElement;
  const drawable = video
    ? new Promise<void>((done) => {
        if (file.readyState >= 2) { done(); return; }
        file.addEventListener("loadeddata", () => done(), { once: true });
        file.addEventListener("error", () => done(), { once: true });
        // An iPhone loads no frame of a film until it is asked to play.
        mute(file);
        file.play().catch(() => undefined);
      })
    : file.decode().catch(() => undefined);
  return Promise.race([
    drawable,
    new Promise<void>((done) => window.setTimeout(done, video ? PATIENCE.video : PATIENCE.image)),
  ]);
}

// React does not reflect `muted` as an attribute, which autoplay policies check.
const mute = (el: HTMLVideoElement) => { el.muted = true; el.defaultMuted = true; };

/** A file that has left the frame, and how many places along the strip it is now. */
export interface Left { i: number; off: number }

/**
 * How many places from the frame a file is on the strip. Those of the open work
 * are in their own order; another work's comes in right beside the frame,
 * however many were skipped to reach it. What has left keeps its place, so
 * everything on the strip moves as one and it never tears.
 */
export function placeOf(seq: readonly Position[], shown: number, trail: readonly Left[], i: number) {
  if (seq[i]!.ai === seq[shown]!.ai) return seq[i]!.fi - seq[shown]!.fi;
  const n = seq.length;
  return trail.find((l) => l.i === i)?.off ?? ((i - shown + n) % n <= n / 2 ? 1 : -1);
}

interface Props {
  works: readonly Artwork[];
  /** Every file of every work, in the order the arrows take them. */
  seq: readonly Position[];
  /** Indices into `seq`: the file on show, the one a step waits for, and the last few left. */
  shown: number;
  coming: number;
  trail: readonly Left[];
  /** Places the whole strip has moved since the work was opened. */
  at: number;
  /** The last step was to another work. */
  crossing: boolean;
  /** Only the file on show, so it has the network to itself. */
  alone: boolean;
}

export default function Plate({ works, seq, shown, coming, trail, at, crossing, alone }: Props) {
  const pos = seq[shown]!, n = seq.length;
  const shape = works[pos.ai]!.media[pos.fi]!;

  // On the strip: every file of the work, the next and the one before (of
  // other works, at its ends) ready to come in, and those still leaving.
  const strip = seq.flatMap((p, i) => {
    const mine = p.ai === pos.ai;
    const near = i === (shown + 1) % n || i === (shown + n - 1) % n;
    if (i !== shown && i !== coming && alone) return [];
    if (!mine && !near && i !== coming && !trail.some((l) => l.i === i)) return [];
    return [{ i, off: placeOf(seq, shown, trail, i), media: works[p.ai]!.media[p.fi]! }];
  });

  return (
    <div className="gal-lightbox-plate">
      <div
        className={`gal-lightbox-frame${crossing ? " is-crossing" : ""}`}
        style={{ "--a": (shape.width / shape.height).toFixed(4), "--w": `${shape.width}px` } as React.CSSProperties}
      >
        {/* It moves in one piece, so stepping on mid-slide never opens a gap. */}
        <div className="gal-lightbox-strip" style={{ "--at": at } as React.CSSProperties}>
          {strip.map(({ i, off, media }) => (
            <div
              key={i}
              data-file={i}
              className={`gal-lightbox-file${i === shown ? " is-on" : i === trail[0]?.i ? " is-left" : ""}`}
              style={{ "--place": at + off } as React.CSSProperties}
              inert={i !== shown}
            >
              <PlateMedia media={media} alt={i === shown ? works[pos.ai]!.title : ""} on={i === shown} />
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}

/** A film plays only while it is the file on show. */
function PlateMedia({ media, alt, on }: { media: Media; alt: string; on: boolean }) {
  const video = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const el = video.current;
    if (!el) return;
    if (!on) { el.pause(); return; }
    mute(el);
    el.play().catch(() => undefined);
  }, [on]);
  if (media.kind === "image") {
    return (
      <Image
        src={media.src}
        alt={alt}
        width={media.width}
        height={media.height}
        sizes={PLATE_SIZES}
        loading="eager"
        fetchPriority={on ? "high" : "low"}
        draggable={false}
      />
    );
  }
  return (
    <video
      ref={video}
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
