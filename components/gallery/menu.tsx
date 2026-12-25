"use client";

import { useState } from "react";
import Link from "next/link";
import Scramble from "@/components/scramble";
import ThemeToggle from "@/components/theme-toggle";

/**
 * The menu over the gallery, all in the typewriter face. Two lines:
 *
 *   frank                                         White tshirt   GitHub   Personal page
 *   All · Paintings · Animations   Medium   Year   Availability   Sort (not on the sphere)   Size (grid only)
 *
 * On a phone the second line folds behind "Filter".
 */

/** The links the menu keeps. Personal page: set the URL here; left empty, the link is not shown. */
export const LINKS = {
  github: "https://github.com/frankllonch",
  personal: "https://frankllonch.com",
};

export type View = "float" | "grid" | "sphere";
/**
 * The views on offer. Only the sphere for now; Float and Grid are still here
 * and work as they did: add them back to this list and the choice reappears.
 */
export const VIEWS: readonly { key: View; label: string }[] = [
  { key: "sphere", label: "Sphere" },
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
  set: (patch: Partial<MenuState>) => void;
}

function Choice<T extends string | number | null>({
  label, options, value, onPick,
}: {
  label: string;
  options: readonly { key: T; label: string }[];
  value: T;
  onPick: (v: T) => void;
}) {
  return (
    <div className="gal-menu-group" role="group" aria-label={label}>
      <span className="gal-menu-key" aria-hidden="true"><Scramble text={label} /></span>
      {options.map((o) => (
        <button
          key={String(o.key)}
          type="button"
          className={`gal-menu-btn${o.key === value ? " is-active" : ""}`}
          aria-pressed={o.key === value}
          onClick={() => onPick(o.key)}
        >
          <Scramble text={o.label} />
        </button>
      ))}
    </div>
  );
}

export default function Menu(p: Props) {
  const [open, setOpen] = useState(false);
  const filtered = p.kind !== "all" || p.medium !== "all" || p.year !== null || p.avail !== "all";

  return (
    <header className={`gal-menu${open ? " is-open" : ""}`} inert={p.inert}>
      <div className="gal-menu-row">
        <Link href="/" className="gal-menu-sig" aria-label="Gallery home"><Scramble text="frank" /></Link>

        {VIEWS.length > 1 && (
          <Choice label="View" options={VIEWS} value={p.view} onPick={(view) => p.set({ view })} />
        )}

        <button
          type="button"
          className={`gal-menu-btn gal-menu-filter${filtered ? " is-active" : ""}`}
          aria-expanded={open}
          aria-controls="gal-menu-filters"
          onClick={() => setOpen((o) => !o)}
        >
          <Scramble text={`Filter${filtered ? ` (${p.shown})` : ""}`} />
        </button>

        <div className="gal-menu-end">
          <ThemeToggle className="gal-menu-btn" />
          <a className="gal-menu-btn gal-menu-link" href={LINKS.github} target="_blank" rel="noopener noreferrer"><Scramble text="GitHub" /></a>
          {LINKS.personal && (
            <a className="gal-menu-btn gal-menu-link" href={LINKS.personal} target="_blank" rel="noopener noreferrer"><Scramble text="Personal page" /></a>
          )}
        </div>
      </div>

      <div className="gal-menu-row gal-menu-filters" id="gal-menu-filters">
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
        {p.view !== "sphere" && (
          <Choice
            label="Sort"
            options={[{ key: "new", label: "Newest" }, { key: "old", label: "Oldest" }] as const}
            value={p.sort}
            onPick={(sort) => p.set({ sort })}
          />
        )}
        {p.view === "grid" && (
          <Choice
            label="Size"
            options={DENSITIES.map((d, i) => ({ key: i, label: d.label }))}
            value={p.density}
            onPick={(density) => p.set({ density })}
          />
        )}
        <span className="gal-menu-count" aria-live="polite">
          <Scramble text={`${p.shown} / ${p.total}`} />
        </span>
      </div>
    </header>
  );
}
