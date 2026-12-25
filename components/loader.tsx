"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FRAMES, FRAME_H, FRAME_W } from "@/components/loader-frames";
import { markIntroDone, onWorksLoaded } from "@/lib/intro";

/**
 * The intro: a guy at his desk, drawing for as long as the works take to load.
 * Once they are in he is interrupted, gets angry and throws his pen at the
 * screen; it blacks everything out, and the gallery comes up out of the black.
 *
 * The drawing is plain SVG and CSS in the page's own HTML, so on a bad
 * connection he is there, and moving, before any script or work has arrived.
 * The script only decides when he stops, and plays the throw.
 */

/** ms each drawing is held: 12 a second. */
const STEP = 1000 / 12;
/** The drawings he loops through, there and back: frame_01 to frame_06. The rest, from frame_07, are the throw. */
const LOOP = 6;
/** Times he goes there and back, however fast the page loads. */
const MIN_ROUNDS = 2;
/** ms of black before the gallery shows. */
const BLACK = 120;
/** ms the gallery takes to come up. */
const EXIT = 450;
/** ms without a single new work arriving before giving up on the missing ones: never trap the page. */
const STALL = 20000;

/** Steps in one round, by file number: 1 2 3 4 5 6 5 4 3 2. */
const ROUND = 2 * (LOOP - 1);

/** Each drawing of the loop is shown on its own steps of the round, by CSS alone. */
const CSS = Array.from({ length: LOOP }, (_, f) => {
  const on = Array.from({ length: ROUND }, (_, s) => (s < LOOP ? s : ROUND - s) === f);
  const keys = on.map((v, s) => `${((s / ROUND) * 100).toFixed(3)}%{visibility:${v ? "visible" : "hidden"}}`).join("");
  return `@keyframes intro-${f}{${keys}}#intro-loader .f${f}{visibility:hidden;animation:intro-${f} ${ROUND * STEP}ms step-end infinite}`;
}).join("") +
  "@media (prefers-reduced-motion:reduce){#intro-loader path{animation:none!important}#intro-loader .f0{visibility:visible}}";

type Stage = "drawing" | "throwing" | "pen" | "black";

export default function Loader() {
  const [stage, setStage] = useState<Stage>("drawing");
  /** The drawing of the throw being shown. */
  const [frame, setFrame] = useState(LOOP);
  const [leaving, setLeaving] = useState(false);
  const [mounted, setMounted] = useState(true);
  const firstRef = useRef<SVGPathElement>(null);

  useEffect(() => {
    const timers = new Set<number>();
    const wait = (ms: number) => new Promise<void>((ok) => { timers.add(window.setTimeout(ok, ms)); });
    let cancelled = false;

    const leave = async () => {
      setLeaving(true);
      await wait(EXIT);
      if (cancelled) return;
      setMounted(false);
      markIntroDone();
    };

    const interrupt = async () => {
      if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return leave();

      // Let him finish the stroke: the throw follows on from the loop's last drawing.
      const now = Number(firstRef.current?.getAnimations()[0]?.currentTime ?? 0) / STEP;
      const rounds = Math.max(MIN_ROUNDS, Math.ceil((now - LOOP) / ROUND));
      // A hair early, or the loop would show its next drawing for an instant.
      await wait((rounds * ROUND + LOOP - now) * STEP - 20);
      if (cancelled) return;

      setStage("throwing");
      for (let f = LOOP; f < FRAMES.length; f++) {
        setFrame(f);
        await wait(STEP);
        if (cancelled) return;
      }
      setStage("pen");
      await wait(STEP);
      if (cancelled) return;
      setStage("black");
      await wait(BLACK);
      if (!cancelled) await leave();
    };

    const stop = onWorksLoaded(STALL, () => { void interrupt(); });
    return () => {
      cancelled = true;
      stop();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);

  // Lock scrolling while the overlay is up.
  useEffect(() => {
    if (!mounted) return;
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = prev;
    };
  }, [mounted]);

  if (!mounted) return null;

  const shell: CSSProperties = {
    position: "fixed",
    inset: 0,
    zIndex: 9999,
    background: stage === "black" ? "#000000" : "#ffffff",
    overflow: "hidden",
    opacity: leaving ? 0 : 1,
    pointerEvents: leaving ? "none" : undefined,
    transition: leaving ? `opacity ${EXIT}ms ease` : undefined,
  };

  const guy: CSSProperties = {
    position: "absolute",
    inset: 0,
    margin: "auto",
    // As big as he is in the drawings, unless the screen is narrow.
    height: "min(60vh, 100vw)",
    width: "auto",
    aspectRatio: `${FRAME_W} / ${FRAME_H}`,
  };

  return (
    <div id="intro-loader" data-stage={stage} data-leaving={leaving || undefined} style={shell} aria-hidden="true">
      {(stage === "drawing" || stage === "throwing") && (
        <svg viewBox={`0 0 ${FRAME_W} ${FRAME_H}`} style={guy} fill="#000000" fillRule="evenodd">
          {stage === "drawing" ? (
            <>
              <style dangerouslySetInnerHTML={{ __html: CSS }} />
              {FRAMES.slice(0, LOOP).map((d, f) => (
                <path key={f} ref={f === 0 ? firstRef : undefined} className={`f${f}`} d={d} />
              ))}
            </>
          ) : (
            <path d={FRAMES[frame]} />
          )}
        </svg>
      )}

      {/* The pen, right up against the screen: black but for two corners. */}
      {stage === "pen" && (
        <svg viewBox="0 0 3840 2160" preserveAspectRatio="xMidYMid slice" style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}>
          <path d="M0 805L1530 0H3840V1249L2195 2160H0z" />
        </svg>
      )}
    </div>
  );
}
