"use client";

import { Fragment, memo, useEffect, useRef } from "react";
import { gsap } from "gsap";
import { ScrambleTextPlugin } from "gsap/ScrambleTextPlugin";

/**
 * The scramble from the personal page (its `wierdtext.tsx`): letters near the
 * pointer turn to asterisks and settle back. The type here is small, so the
 * reach is a multiple of the font size instead of a fixed number of pixels.
 *
 * Plain inline spans, rendered by React, instead of SplitText's inline-blocks:
 * those would lose the menu's underline. Plex Mono gives the asterisk the same
 * width as every letter, so nothing shifts while it scrambles.
 */

/* ------------------------------------------------------------- tunables */

export const SCRAMBLE = {
  /** Reach around the pointer, in font sizes: 18px on the menu's 12px type. */
  radius: 1.5,
  /** Seconds for the letter right under the pointer to settle; less further out. */
  duration: 0.4,
  speed: 0.5,
  chars: "*",
} as const;

const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Remembered: the panel renders with every step of a slider, and its words do not change. */
export default memo(function Scramble({ text }: { text: string }) {
  const rootRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!root || reduced()) return;
    gsap.registerPlugin(ScrambleTextPlugin);

    const chars = [...root.querySelectorAll<HTMLElement>(".scramble-char")];
    let frame = 0, x = 0, y = 0;

    const run = () => {
      frame = 0;
      const radius = parseFloat(getComputedStyle(root).fontSize) * SCRAMBLE.radius;
      // Every box is read before any letter is touched: one layout per frame.
      const near = chars.flatMap((el) => {
        const b = el.getBoundingClientRect();
        const dist = Math.hypot(x - (b.left + b.width / 2), y - (b.top + b.height / 2));
        return dist < radius ? [{ el, dist }] : [];
      });
      for (const { el, dist } of near) {
        gsap.to(el, {
          overwrite: true,
          duration: SCRAMBLE.duration * (1 - dist / radius),
          scrambleText: { text: el.dataset.char ?? "", chars: SCRAMBLE.chars, speed: SCRAMBLE.speed },
          ease: "none",
        });
      }
    };
    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      x = e.clientX; y = e.clientY;
      if (!frame) frame = requestAnimationFrame(run);
    };

    root.addEventListener("pointermove", onMove);
    return () => {
      root.removeEventListener("pointermove", onMove);
      if (frame) cancelAnimationFrame(frame);
      gsap.killTweensOf(chars);
      for (const el of chars) el.textContent = el.dataset.char ?? "";
    };
  }, [text]);

  return (
    <span ref={rootRef} className="scramble">
      {/* The words whole for screen readers; the loose letters are only for the eye. */}
      <span className="sr-only">{text}</span>
      {/* Keyed on the text, so a new one gets fresh letters and never one mid-scramble. */}
      <span key={text} aria-hidden="true">
        {text.split(/(\s+)/).map((part, i) =>
          /^\s*$/.test(part)
            ? <Fragment key={i}>{part}</Fragment>
            : Array.from(part, (c, j) => (
                <span key={`${i}-${j}`} className="scramble-char" data-char={c}>{c}</span>
              )),
        )}
      </span>
    </span>
  );
});

/** Put `text` in an element, all of it scrambling into place. For the pointer label, which is always under the pointer. */
export function scrambleInto(el: HTMLElement, text: string) {
  gsap.killTweensOf(el);
  el.textContent = text;
  if (reduced()) return;
  gsap.registerPlugin(ScrambleTextPlugin);
  gsap.to(el, {
    duration: SCRAMBLE.duration,
    scrambleText: { text, chars: SCRAMBLE.chars, speed: SCRAMBLE.speed },
    ease: "none",
  });
}
