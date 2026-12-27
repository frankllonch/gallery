"use client";

import { useEffect, useRef, useState, type CSSProperties } from "react";
import { FRAMES, FRAME_H, FRAME_W } from "@/components/loader-frames";
import { DRAWING_FONT } from "@/components/loader-font";
import { markIntroDone, onWorks } from "@/lib/intro";
import { SETTLE_CURVE, swellCss } from "@/lib/swell";

/**
 * The intro: a guy at his desk, drawing for as long as the works take to load.
 * Once they are in he is interrupted, gets angry and throws his pen at the
 * screen; it blacks everything out, and the gallery comes up out of the black.
 *
 * Under him the word "drawing" is the progress bar: half see-through, it turns
 * solid from left to right as the works come in. Its letters grow and shrink
 * all the while (lib/swell.ts), and come to rest when it is full; only then
 * does he throw.
 *
 * All of it is plain SVG and CSS in the page's own HTML, so on a bad
 * connection he is there, and moving, before any script or work has arrived.
 * The script only decides when he stops, and plays the throw.
 */

/** ms each drawing is held: 12 a second. */
const STEP = 1000 / 12;
/** The drawings he loops through, there and back: frame_01 to frame_06. The rest, from frame_07, are the throw. */
const LOOP = 6;
/** Times he goes there and back, however fast the page loads. */
const MIN_ROUNDS = 2;
const WORD = "drawing";
/** How see-through the word starts. */
const FAINT = 0.5;
/** ms the word takes to fill, at the least. With SETTLE it fits in the two rounds he always draws. */
const FILL = 1250;
/** ms its letters take to come to rest once it is full, and the weight they rest at. */
const SETTLE = 600;
const BOLD = 700;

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
  `@font-face{font-family:"Drawing Mono";src:url(${DRAWING_FONT}) format("woff2");font-weight:100 700;font-display:block}` +
  "#intro-loader .word{mask-position:100% 0}" +
  swellCss(WORD.length, (i) => `#intro-loader .l${i}`) +
  "@media (prefers-reduced-motion:reduce){#intro-loader path,#intro-loader span{animation:none!important}#intro-loader .f0{visibility:visible}}";

type Stage = "drawing" | "throwing" | "pen" | "black";

export default function Loader() {
  const [stage, setStage] = useState<Stage>("drawing");
  /** The drawing of the throw being shown. */
  const [frame, setFrame] = useState(LOOP);
  const [leaving, setLeaving] = useState(false);
  const [mounted, setMounted] = useState(true);
  const firstRef = useRef<SVGPathElement>(null);
  const wordRef = useRef<HTMLDivElement>(null);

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

    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    /** ms since he started drawing, which may be well before this script arrived. */
    const drawn = () => Number(firstRef.current?.getAnimations()[0]?.currentTime ?? 0);

    // The word follows the works, smoothly, and no faster than FILL.
    let share = 0, filled = 0, last = 0, frame = 0;
    let full: () => void = () => undefined;
    const whenFull = new Promise<void>((ok) => { full = ok; });
    const fill = (now: number) => {
      const dt = last ? now - last : 0;
      last = now;
      const to = Math.min(share, reduced ? 1 : drawn() / FILL);
      filled = Math.max(filled, Math.min(to, filled + (to - filled) * (1 - Math.exp(-dt / 90)) + dt / 8000));
      if (wordRef.current) wordRef.current.style.maskPosition = `${(1 - filled) * 100}% 0`;
      if (filled < 1) frame = requestAnimationFrame(fill);
      else full();
    };
    frame = requestAnimationFrame(fill);

    const interrupt = async () => {
      await whenFull;
      if (cancelled) return;
      if (reduced) return leave();

      for (const el of wordRef.current?.children ?? []) {
        el.animate(
          [{ fontWeight: getComputedStyle(el).fontWeight }, { fontWeight: BOLD }],
          { duration: SETTLE, easing: SETTLE_CURVE, fill: "forwards" },
        );
      }
      await wait(SETTLE);
      if (cancelled) return;

      // Let him finish the stroke: the throw follows on from the loop's last drawing.
      const now = drawn() / STEP;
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

    const stop = onWorks(STALL, (s) => { share = s; }, () => { void interrupt(); });
    return () => {
      cancelled = true;
      stop();
      cancelAnimationFrame(frame);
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

  const scene: CSSProperties = {
    position: "absolute",
    inset: 0,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    color: "#000000",
  };

  const guy: CSSProperties = {
    // As big as he is in the drawings, unless the screen is narrow.
    height: "min(60vh, 100vw)",
    width: "auto",
    aspectRatio: `${FRAME_W} / ${FRAME_H}`,
  };

  // Seen through a sheet twice as wide as itself, solid on the left and faint
  // on the right with a clean edge between (frank wants no fade), which `fill` slides across.
  const word: CSSProperties = {
    marginTop: "min(1.5vh, 2.5vw)",
    padding: "0 0.1em",
    fontFamily: '"Drawing Mono", var(--mono)',
    fontWeight: BOLD,
    fontSize: "min(6vh, 10vw)",
    lineHeight: 1.3,
    whiteSpace: "nowrap",
    maskImage: `linear-gradient(90deg, #000 50%, rgba(0, 0, 0, ${FAINT}) 50%)`,
    maskSize: "200% 100%",
    maskRepeat: "no-repeat",
  };

  return (
    <div id="intro-loader" data-stage={stage} data-leaving={leaving || undefined} style={shell} aria-hidden="true">
      <style dangerouslySetInnerHTML={{ __html: CSS }} />
      {(stage === "drawing" || stage === "throwing") && (
        <div style={scene}>
          <svg viewBox={`0 0 ${FRAME_W} ${FRAME_H}`} style={guy} fill="#000000" fillRule="evenodd">
            {stage === "drawing" ? FRAMES.slice(0, LOOP).map((d, f) => (
              <path key={f} ref={f === 0 ? firstRef : undefined} className={`f${f}`} d={d} />
            )) : (
              <path d={FRAMES[frame]} />
            )}
          </svg>
          {/* Where the sheet starts is in the class, not the style: only the script moves it. */}
          <div ref={wordRef} className="word" style={word}>
            {Array.from(WORD, (c, i) => <span key={i} className={`l${i}`}>{c}</span>)}
          </div>
        </div>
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
