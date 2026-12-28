"use client";

import { useEffect, useRef } from "react";
import Image from "next/image";
import type { Artwork, Media } from "@/lib/artwork";

/**
 * The picture in the lightbox: every file of the open work, side by side on a
 * strip behind a frame the shape of the one on show. Going from one file to
 * another slides the strip while the frame takes the next one's proportions.
 * Nothing is mounted or loaded again, so there is no blank in between.
 *
 * Give it `key={art.slug}`: another work is another strip, not a slide.
 */

const PLATE_SIZES = "(max-width: 900px) 92vw, 60vw";
/** ms: how long a step waits for a file that is still loading before it slides anyway. */
const WAIT = 4000;

const shape = (m: Media) =>
  ({ "--a": (m.width / m.height).toFixed(4), "--w": `${m.width}px` }) as React.CSSProperties;

/** Resolves once a file on the strip can be drawn, so it never slides in empty. */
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

export default function Plate({ art, fi }: { art: Artwork; fi: number }) {
  return (
    <div className="gal-lightbox-plate">
      {/* Holds the room of the tallest file, so the words under it on a phone stay put. */}
      {art.media.length > 1 && art.media.map((m) => (
        <div key={m.src} className="gal-lightbox-room" style={shape(m)} aria-hidden="true" />
      ))}
      <div className="gal-lightbox-frame" style={shape(art.media[fi]!)}>
        {art.media.map((m, i) => (
          <div
            key={m.src}
            className={`gal-lightbox-file${i === fi ? " is-on" : ""}`}
            style={{ "--at": i - fi } as React.CSSProperties}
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
