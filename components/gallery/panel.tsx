"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import Link from "next/link";
import Scramble from "@/components/scramble";
import ThemeToggle from "@/components/theme-toggle";
import type { Push, Reading, Side, Spot, World } from "./world";
import {
  BODIES, CHARACTER, FORMATIONS, GLOBE, LATTICE, PRESETS, REALITY,
  applyBody, applyPreset, change, getVersion, randomBody, reset, restore, settings, subscribe,
  type BodyName, type Group, type NumberKey, type PresetName, type Row,
} from "./world-settings";
import "./panel.css";

/**
 * The control panel, down the right side: the front end of a piece of
 * industrial software from the eighties. Position on top, always; under it six
 * pages, on the keys 1 to 6: the works (the filters), the lattice (every
 * control of the wavy shader), the globe, the body, reality, and the system.
 *
 * H puts it away. On a phone it starts away, and a pad to move with takes its
 * place. Which rows there are is in world-settings.ts.
 */

/** The links the panel keeps. */
export const LINKS = {
  github: "https://github.com/frankllonch",
  personal: "https://frankllonch.com",
};

export type View = "float" | "grid" | "world";
/**
 * The views on offer. Only the world for now; Float and Grid are still here
 * and work as they did: add them back to this list and the choice reappears.
 * (Grid is also what a browser without WebGL gets.)
 */
export const VIEWS: readonly { key: View; label: string }[] = [
  { key: "world", label: "World" },
  // { key: "float", label: "Float" },
  // { key: "grid", label: "Grid" },
];

export type KindFilter = "all" | "painting" | "animation";
export type MediumFilter = "all" | "digital" | "analog";
export type Availability = "all" | "sale" | "unavailable";
export type Sort = "new" | "old";

export const DENSITIES = [
  { unit: 300, label: "L" },
  { unit: 200, label: "M" },
  { unit: 130, label: "S" },
] as const;
export const DEFAULT_DENSITY = 1;

const KINDS: { key: KindFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "painting", label: "Paintings" },
  { key: "animation", label: "Animations" },
];
const MEDIUMS: { key: MediumFilter; label: string }[] = [
  { key: "all", label: "All" },
  { key: "digital", label: "Digital" },
  { key: "analog", label: "Analog" },
];
const AVAIL: { key: Availability; label: string }[] = [
  { key: "all", label: "Any" },
  { key: "sale", label: "For sale" },
  { key: "unavailable", label: "Not available" },
];

const FLAT_PAGES = ["Works", "System"] as const;
const PAGES = ["Works", "Lattice", "Globe", "Body", "Reality", "System"] as const;
type Page = (typeof PAGES)[number];
const SPOTS: { key: Spot; label: string }[] = [
  { key: "home", label: "Home" }, { key: "top", label: "Top" }, { key: "inside", label: "Inside" }, { key: "below", label: "Below" },
];

const SIDES: { key: Side; label: string }[] = [
  { key: "back", label: "Back" }, { key: "side", label: "Side" }, { key: "front", label: "Front" }, { key: "face", label: "Face" },
];

/** Below this the panel covers the world instead of standing beside it. Also in panel.css. */
const NARROW = 900;
/** Below this the Body page takes only the bottom of the screen, this share of it, so you see what you change. Also in panel.css. */
const PHONE = 600;
const LOW = 0.5;
/** Must match `--panel-w` in panel.css. */
const WIDTH = 320;
/** Frames between two readings of the instruments: numbers that change faster cannot be read. */
const EVERY = 6;

export interface MenuState {
  view: View;
  kind: KindFilter;
  medium: MediumFilter;
  year: number | null;
  avail: Availability;
  sort: Sort;
  density: number;
}

interface Props extends MenuState {
  years: readonly number[];
  shown: number;
  total: number;
  inert: boolean;
  /** Null until there is one. */
  world: World | null;
  set: (patch: Partial<MenuState>) => void;
}

/* --------------------------------------------------------------- parts */

function Choice<T extends string | number | null>({
  label, options, value, onPick,
}: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="ctl-choice" role="group" aria-label={label}>
      <div className="ctl-key" aria-hidden="true"><Scramble text={label} /></div>
      <div className="ctl-options">
        {options.map((o) => (
          <button
            key={String(o.key)}
            type="button"
            className={`ctl-btn${o.key === value ? " is-on" : ""}`}
            aria-pressed={o.key === value}
            onClick={() => onPick(o.key)}
          >
            <Scramble text={o.label} />
          </button>
        ))}
      </div>
    </div>
  );
}

const places = (step: number) => (step >= 1 ? 0 : step >= 0.1 ? 1 : step >= 0.01 ? 2 : step >= 0.001 ? 3 : 4);

function Slider({ k, label, min, max, step }: { k: NumberKey; label: string; min: number; max: number; step: number }) {
  const v = settings[k];
  const text = v.toFixed(places(step));
  const [draft, setDraft] = useState<string | null>(null);
  const commit = () => {
    const n = draft === null ? NaN : Number(draft.replace(",", "."));
    if (Number.isFinite(n) && draft!.trim()) change({ [k]: Math.min(max, Math.max(min, n)) });
    setDraft(null);
  };
  return (
    <div className="ctl-row">
      <div className="ctl-key"><Scramble text={label} /></div>
      <input
        type="range" className="ctl-range" aria-label={label}
        min={min} max={max} step={step} value={v}
        style={{ "--v": `${((v - min) / (max - min)) * 100}%` } as React.CSSProperties}
        onChange={(e) => change({ [k]: Number(e.target.value) })}
      />
      <input
        type="text" inputMode="decimal" className="ctl-num" aria-label={`${label}, value`}
        value={draft ?? text}
        onFocus={(e) => { setDraft(text); e.target.select(); }}
        onChange={(e) => setDraft(e.target.value)}
        onBlur={commit}
        onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }}
      />
    </div>
  );
}

function Control({ row }: { row: Row }) {
  if (row.kind === "slider") return <Slider k={row.key} label={row.label} min={row.min} max={row.max} step={row.step} />;
  if (row.kind === "switch") {
    const on = settings[row.key];
    return (
      <button type="button" className="ctl-row ctl-switch" role="switch" aria-checked={on} aria-label={row.label} onClick={() => change({ [row.key]: !on })}>
        <div className="ctl-key"><Scramble text={row.label} /></div>
        <div className={`ctl-flag${on ? " is-on" : ""}`} aria-hidden="true"><i>Off</i><i>On</i></div>
      </button>
    );
  }
  return (
    <label className="ctl-row">
      <div className="ctl-key"><Scramble text={row.label} /></div>
      <input type="color" className="ctl-color" aria-label={row.label} value={settings[row.key]} onChange={(e) => change({ [row.key]: e.target.value })} />
      <div className="ctl-hex">{settings[row.key].slice(1)}</div>
    </label>
  );
}

function Groups({ groups, open }: { groups: readonly Group[]; open: number }) {
  return groups.map((g, i) => (
    <details key={g.title} className="ctl-group" open={i < open}>
      <summary><Scramble text={g.title} /></summary>
      {g.rows.map((r) => <Control key={r.key} row={r} />)}
    </details>
  ));
}

/** Works for as long as it is held down. */
function Hold({ way, label, name, world, className = "ctl-btn" }: { way: Push; label: string; name: string; world: World | null; className?: string }) {
  const id = `hold-${way}`;
  const go = () => world?.push(id, way), stop = () => world?.push(id, null);
  return (
    <button
      type="button" className={className} aria-label={name}
      onPointerDown={(e) => { e.currentTarget.setPointerCapture(e.pointerId); go(); }}
      onPointerUp={stop} onPointerCancel={stop} onLostPointerCapture={stop} onBlur={stop}
      onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); go(); } }}
      onKeyUp={stop}
      onContextMenu={(e) => e.preventDefault()}
    >
      {label}
    </button>
  );
}

const signed = (v: number, digits = 2) => `${v < 0 ? "-" : "+"}${Math.abs(v).toFixed(digits).padStart(5 + digits, "0")}`;

/** A number that follows you, and takes you there when you type another. */
function Dial({ name, dials, onGo }: { name: string; dials: React.RefObject<Map<string, HTMLInputElement>>; onGo: (v: number) => void }) {
  return (
    <input
      type="text" inputMode="text" className="ctl-dial" aria-label={name} defaultValue="+0000.00"
      ref={(el) => { if (el) dials.current.set(name, el); else dials.current.delete(name); }}
      onFocus={(e) => e.target.select()}
      onKeyDown={(e) => {
        if (e.key === "Escape") e.currentTarget.blur();
        if (e.key !== "Enter") return;
        const v = Number(e.currentTarget.value.replace(",", "."));
        if (Number.isFinite(v)) onGo(v);
        e.currentTarget.blur();
      }}
    />
  );
}

/** From above, you in the middle and facing up: the lines are the world's, the square is the globe. */
function drawRadar(c: CanvasRenderingContext2D, r: Reading, ink: string) {
  const S = c.canvas.width, m = S / 2, RANGE = 60, k = m / RANGE, LINE = 20;
  const a = (r.heading * Math.PI) / 180, sin = Math.sin(a), cos = Math.cos(a);
  const at = (x: number, z: number) => { const dx = x - r.x, dz = z - r.z; return [m + (dx * cos + dz * sin) * k, m + (-dx * sin + dz * cos) * k] as const; };
  c.clearRect(0, 0, S, S);
  c.strokeStyle = c.fillStyle = ink;
  c.lineWidth = S / 90;
  c.globalAlpha = 0.35;
  c.beginPath();
  const reach = RANGE * 1.5, line = (v: number) => Math.round(v / LINE) * LINE;
  for (let d = -reach; d <= reach; d += LINE) {
    const x = line(r.x + d), z = line(r.z + d);
    c.moveTo(...at(x, r.z - reach)); c.lineTo(...at(x, r.z + reach));
    c.moveTo(...at(r.x - reach, z)); c.lineTo(...at(r.x + reach, z));
  }
  c.stroke();
  c.globalAlpha = 1;
  c.beginPath();
  c.moveTo(m, m); c.lineTo(m - m * 0.42, 0);
  c.moveTo(m, m); c.lineTo(m + m * 0.42, 0);
  c.stroke();
  let [x, y] = at(r.globe[0], r.globe[2]);
  const off = Math.max(Math.abs(x - m), Math.abs(y - m)) / (m * 0.9), b = S / 14;
  if (off > 1) { x = m + (x - m) / off; y = m + (y - m) / off; c.strokeRect(x - b / 2, y - b / 2, b, b); }
  else c.fillRect(x - b / 2, y - b / 2, b, b);
  c.fillRect(m - 1.5, m - S / 20, 3, S / 10);
  c.fillRect(m - S / 20, m - 1.5, S / 10, 3);
}

/* --------------------------------------------------------------- panel */

export default function Panel(p: Props) {
  useSyncExternalStore(subscribe, getVersion, () => 0);
  // Hidden until it is asked for: the page opens on the world alone (frank).
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState<Page>("Works");
  const [note, setNote] = useState("");
  const { world, view } = p;
  const inWorld = view === "world";
  const pages = inWorld ? PAGES : FLAT_PAGES;
  const shownPage: Page = inWorld || page === "System" ? page : "Works";
  const low = shownPage === "Body";

  const dials = useRef(new Map<string, HTMLInputElement>());
  const cells = useRef(new Map<string, HTMLElement>());
  const radar = useRef<HTMLCanvasElement>(null);
  const marker = useRef<HTMLButtonElement>(null);
  const cell = (name: string) => (el: HTMLElement | null) => { if (el) cells.current.set(name, el); else cells.current.delete(name); };

  useEffect(() => restore(), []);

  // The world looks at the middle of what the panel leaves free.
  useEffect(() => {
    const fit = () => world?.setInset(
      open && window.innerWidth >= NARROW ? WIDTH : 0,
      open && low && window.innerWidth < PHONE ? window.innerHeight * LOW : 0,
    );
    fit();
    window.addEventListener("resize", fit);
    return () => window.removeEventListener("resize", fit);
  }, [world, open, low]);

  // The instruments are written straight onto the page: React has no part in what changes every frame.
  useEffect(() => {
    if (!world) return;
    let n = 0;
    const c = radar.current?.getContext("2d");
    const write = (name: string, text: string) => { const el = cells.current.get(name); if (el && el.textContent !== text) el.textContent = text; };
    const dial = (name: string, text: string) => { const el = dials.current.get(name); if (el && document.activeElement !== el && el.value !== text) el.value = text; };
    world.onFrame = () => {
      const r = world.read();
      const m = marker.current;
      if (m) {
        // The globe is out of sight: an arrow at the edge says which way, and how far.
        const w = window.innerWidth - (open && window.innerWidth >= NARROW ? WIDTH : 0), h = window.innerHeight, pad = 46;
        let dx = r.marker.x - w / 2, dy = r.marker.y - h / 2;
        if (!r.marker.ahead) { dx = -dx; dy = -dy; }
        const out = Math.max(Math.abs(dx) / (w / 2 - pad), Math.abs(dy) / (h / 2 - pad));
        const lost = (!r.marker.ahead || out > 1.15) && r.distance > settings.radius * 1.5;
        m.hidden = !lost;
        if (lost) {
          m.style.transform = `translate(${(w / 2 + dx / out).toFixed(1)}px, ${(h / 2 + dy / out).toFixed(1)}px) translate(-50%, -50%)`;
          (m.firstElementChild as HTMLElement).style.transform = `rotate(${Math.atan2(dy, dx)}rad)`;
          m.lastElementChild!.textContent = `Works ${Math.round(r.distance)}`;
        }
      }
      if (n++ % EVERY) return;
      dial("X", signed(r.x)); dial("Y", signed(r.y)); dial("Z", signed(r.z));
      dial("Heading", r.heading.toFixed(1).padStart(5, "0")); dial("Pitch", signed(r.pitch, 1));
      write("speed", r.speed.toFixed(1).padStart(5, "0"));
      write("range", r.distance.toFixed(1).padStart(6, "0"));
      write("fps", `${r.fps} fps`);
      write("target", r.target || "None");
      if (c) drawRadar(c, r, getComputedStyle(c.canvas).color);
    };
    return () => { world.onFrame = null; };
  }, [world, open]);

  const { inert } = p;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (inert || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.target instanceof Element && e.target.closest("input, select, textarea")) return;
      const at = pages[Number(e.key) - 1];
      if (at) { setPage(at); setOpen(true); }
      else if (e.key === "h" || e.key === "H") setOpen((o) => !o);
      else if (e.key === " " && inWorld && !settings.walk && !settings.third && !(e.target instanceof HTMLButtonElement) && !(e.target as Element).closest?.("summary")) {
        change({ paused: !settings.paused });
        e.preventDefault();
      }
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [inert, inWorld, pages]);

  const say = useCallback((text: string) => {
    setNote(text);
    window.setTimeout(() => setNote(""), 1800);
  }, []);
  /** The settings, and where you are standing: enough to come back to exactly this. */
  const copy = () => {
    const r = world?.read(), round = (v: number) => Number(v.toFixed(2));
    const view = r && { x: round(r.eye[0]), y: round(r.eye[1]), z: round(r.eye[2]), heading: round(r.heading), pitch: round(r.pitch) };
    return navigator.clipboard.writeText(JSON.stringify({ ...settings, view }, null, 2)).then(() => say("Copied"), () => say("Copy refused"));
  };
  const savePng = () => world?.picture((png) => {
    if (!png) return;
    const a = document.createElement("a");
    a.download = "gallery-world.png";
    a.href = URL.createObjectURL(png);
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    say("Saved");
  });

  // Over the panel the head (components/face.tsx) would cover what it points at: a cross instead.
  const over = (on: boolean) => () => { document.documentElement.classList.toggle("over-panel", on); };
  useEffect(() => () => document.documentElement.classList.remove("over-panel"), []);

  return (
    <>
      {inWorld && (
        <div className="ctl-hud" inert={inert}>
          <button ref={marker} type="button" className="ctl-marker" hidden onClick={() => world?.go("home")}>
            <span aria-hidden="true">►</span><span />
          </button>
          <div className="ctl-help" aria-hidden="true">
            <span><b>WASD</b> {settings.walk ? "run" : "move"}</span>
            {settings.walk ? <span><b>Space</b> jump</span> : <span><b>Q E</b> down up</span>}
            <span><b>Shift</b> {settings.walk && settings.third ? "sprint" : "fast"}</span>
            <span><b>F</b> {settings.walk ? "fly" : "land"}</span>
            <span><b>V</b> {settings.third ? "first person" : "third person"}</span>
            <span><b>Drag</b> look</span><span><b>Scroll</b> {settings.third ? "zoom" : "go there"}</span><span><b>H</b> panel</span>
          </div>
          <div className="ctl-pad" role="group" aria-label="Move">
            <button type="button" className="ctl-btn ctl-wide" onClick={() => change({ walk: !settings.walk })}>{settings.walk ? "Fly" : "Land"}</button>
            <button type="button" className="ctl-btn" aria-label={settings.third ? "First person" : "Third person"} onClick={() => change({ third: !settings.third })}>{settings.third ? "1st" : "3rd"}</button>
            {settings.walk
              ? <button type="button" className="ctl-btn" onPointerDown={() => world?.jump()} onKeyDown={(e) => { if (e.key === "Enter") world?.jump(); }}>Jump</button>
              : <Hold world={world} way="up" name="Up" label="Up" />}
            <Hold world={world} way="ahead" name="Forward" label="▲" />
            <Hold world={world} way="down" name="Down" label="Dn" />
            <Hold world={world} way="left" name="Left" label="◄" />
            <Hold world={world} way="back" name="Back" label="▼" />
            <Hold world={world} way="right" name="Right" label="►" />
          </div>
        </div>
      )}

      <button type="button" className={`ctl ctl-tab${open ? " is-away" : ""}`} inert={inert || open} aria-expanded={open} aria-controls="panel" onClick={() => setOpen(true)} onPointerEnter={over(true)} onPointerLeave={over(false)}>
        <Scramble text="Panel" />
      </button>

      <aside id="panel" className={`ctl ctl-panel${open ? "" : " is-away"}${low ? " is-low" : ""}`} aria-label="Control panel" inert={inert || !open} onPointerEnter={over(true)} onPointerLeave={over(false)}>
        <header className="ctl-title">
          <Link href="/" aria-label="Gallery home"><Scramble text="Frank" /></Link>
          <button type="button" aria-label="Hide the panel" onClick={() => { over(false)(); setOpen(false); }}><Scramble text="Hide" /></button>
        </header>

        {inWorld && (
          <section className="ctl-nav" aria-label="Position">
            <div className="ctl-where">
              <div>
                {(["x", "y", "z"] as const).map((a) => (
                  <div className="ctl-axis" key={a}>
                    <b>{a}</b>
                    <Hold world={world} way={`${a}-`} name={`Move along ${a}, minus`} label="-" />
                    <Dial name={a.toUpperCase()} dials={dials} onGo={(v) => world?.goTo({ [a]: v })} />
                    <Hold world={world} way={`${a}+`} name={`Move along ${a}, plus`} label="+" />
                  </div>
                ))}
              </div>
              <canvas ref={radar} className="ctl-radar" width={176} height={176} aria-hidden="true" />
            </div>
            <div className="ctl-readings">
              <div><i>Hdg</i><Dial name="Heading" dials={dials} onGo={(v) => world?.goTo({ heading: v })} /></div>
              <div><i>Pitch</i><Dial name="Pitch" dials={dials} onGo={(v) => world?.goTo({ pitch: v })} /></div>
              <div><i>Speed</i><b ref={cell("speed")}>000.0</b></div>
              <div><i>Works</i><b ref={cell("range")}>0000.0</b></div>
            </div>
            <div className="ctl-target"><i>Target</i><b ref={cell("target")}>None</b></div>
            <div className="ctl-options ctl-even">
              {SPOTS.map((s) => (
                <button key={s.key} type="button" className="ctl-btn" disabled={settings.walk} onClick={() => world?.go(s.key)}><Scramble text={s.label} /></button>
              ))}
            </div>
            <div className="ctl-options ctl-even">
              <button type="button" className={`ctl-btn${settings.walk ? "" : " is-on"}`} aria-pressed={!settings.walk} onClick={() => change({ walk: false })}><Scramble text="Fly" /></button>
              <button type="button" className={`ctl-btn${settings.walk ? " is-on" : ""}`} aria-pressed={settings.walk} onClick={() => change({ walk: true })}><Scramble text="Walk" /></button>
              <button type="button" className="ctl-btn" disabled={!settings.walk} onClick={() => world?.jump()}><Scramble text="Jump" /></button>
            </div>
            <div className="ctl-options ctl-even">
              <button type="button" className={`ctl-btn${settings.third ? "" : " is-on"}`} aria-pressed={!settings.third} onClick={() => change({ third: false })}><Scramble text="1st person" /></button>
              <button type="button" className={`ctl-btn${settings.third ? " is-on" : ""}`} aria-pressed={settings.third} onClick={() => change({ third: true })}><Scramble text="3rd person" /></button>
            </div>
            <Slider k="travel" label="Travel speed" min={1} max={120} step={1} />
          </section>
        )}

        <nav className="ctl-pages" aria-label="Pages" style={{ "--n": pages.length } as React.CSSProperties}>
          {pages.map((name, i) => (
            <button key={name} type="button" className={name === shownPage ? "is-on" : ""} aria-current={name === shownPage ? "page" : undefined} onClick={() => setPage(name)}>
              <i>{i + 1}</i><Scramble text={name} />
            </button>
          ))}
        </nav>

        <div className="ctl-page" key={shownPage}>
          {shownPage === "Works" && (
            <>
              {VIEWS.length > 1 && <Choice label="View" options={VIEWS} value={view} onPick={(v) => p.set({ view: v })} />}
              <Choice label="Show" options={KINDS} value={p.kind} onPick={(kind) => p.set({ kind })} />
              <Choice label="Medium" options={MEDIUMS} value={p.medium} onPick={(medium) => p.set({ medium })} />
              {p.years.length > 1 && (
                <Choice
                  label="Year"
                  options={[{ key: null, label: "All" }, ...p.years.map((y) => ({ key: y, label: String(y) }))]}
                  value={p.year}
                  onPick={(year) => p.set({ year })}
                />
              )}
              <Choice label="Buy" options={AVAIL} value={p.avail} onPick={(avail) => p.set({ avail })} />
              {/* A globe has no first and last, so there is nothing to sort on it. */}
              {!inWorld && (
                <Choice
                  label="Sort"
                  options={[{ key: "new", label: "Newest" }, { key: "old", label: "Oldest" }] as const}
                  value={p.sort}
                  onPick={(sort) => p.set({ sort })}
                />
              )}
              {view === "grid" && (
                <Choice label="Size" options={DENSITIES.map((d, i) => ({ key: i, label: d.label }))} value={p.density} onPick={(density) => p.set({ density })} />
              )}
            </>
          )}

          {shownPage === "Lattice" && (
            <>
              <label className="ctl-row ctl-preset">
                <div className="ctl-key"><Scramble text="Preset" /></div>
                <select value={settings.preset} onChange={(e) => applyPreset(e.target.value as PresetName)}>
                  {PRESETS.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <Groups groups={LATTICE} open={2} />
            </>
          )}

          {shownPage === "Globe" && (
            <>
              <Choice label="Formation" options={FORMATIONS} value={settings.formation} onPick={(formation) => change({ formation })} />
              <Groups groups={GLOBE} open={2} />
            </>
          )}

          {shownPage === "Body" && (
            <>
              <label className="ctl-row ctl-preset">
                <div className="ctl-key"><Scramble text="Character" /></div>
                <select value={settings.body} onChange={(e) => applyBody(e.target.value as BodyName)}>
                  {BODIES.map((name) => <option key={name}>{name}</option>)}
                </select>
              </label>
              <div className="ctl-options ctl-even ctl-body">
                <button type="button" className="ctl-btn" onClick={randomBody}><Scramble text="Random" /></button>
                <button type="button" className="ctl-btn" onClick={() => applyBody(settings.body)}><Scramble text="Reset body" /></button>
              </div>
              <div className="ctl-options ctl-even ctl-body" role="group" aria-label="Look at the body from">
                {SIDES.map((s) => (
                  <button key={s.key} type="button" className="ctl-btn" onClick={() => world?.regard(s.key)}><Scramble text={s.label} /></button>
                ))}
              </div>
              <Groups groups={CHARACTER} open={1} />
            </>
          )}

          {shownPage === "Reality" && <Groups groups={REALITY} open={3} />}

          {shownPage === "System" && (
            <div className="ctl-list">
              <ThemeToggle className="ctl-btn" />
              {inWorld && (
                <>
                  <button type="button" className="ctl-btn" onClick={copy}><Scramble text="Copy settings as JSON" /></button>
                  <button type="button" className="ctl-btn" onClick={savePng}><Scramble text="Save PNG" /></button>
                  <button type="button" className="ctl-btn" onClick={() => { reset(); world?.go("home"); say("Reset"); }}><Scramble text="Reset the world" /></button>
                </>
              )}
              <a className="ctl-btn" href={LINKS.github} target="_blank" rel="noopener noreferrer"><Scramble text="GitHub" /></a>
              <a className="ctl-btn" href={LINKS.personal} target="_blank" rel="noopener noreferrer"><Scramble text="Personal page" /></a>
            </div>
          )}
        </div>

        <footer className="ctl-status">
          <div aria-live="polite">{note || `${p.shown} of ${p.total} works`}</div>
          {inWorld && <div ref={cell("fps")} aria-hidden="true" />}
        </footer>
      </aside>
    </>
  );
}
