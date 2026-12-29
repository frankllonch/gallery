/**
 * Everything the control panel can change about the world, in one plain object.
 *
 * The lattice's settings, their names, ranges and presets are those of frank's
 * wavy shader (graphicalexperiments/wavy-shader, the one on frankllonch.com
 * under "useless stuff", whose pointer settings these are). The rest is the
 * world built round it: the globe, the traveller and the picture itself.
 *
 * world.ts reads the object every frame; the panel writes it through `change`.
 * It is remembered in the browser, as the shader does.
 */

/* ------------------------------------------------------------- lattice */

const presetLooks = {
  // The first two are frank's own, from the panel (Dec 28), the first is how the world opens. The others are the shader's.
  "Magenta / black / white": {
    colorHigh: "#ff14f0", colorMid: "#ff5fb4", colorLow: "#000000", fogColor: "#ebebeb",
    midPos: 0.765, midWidth: 0.45, bands: 1, bandShift: 0,
    amp: 2.2, ridge: 0.2, ridgeFreq: 0.3, ridgeAngle: 0, ridgeSpeed: 0.3,
    crate: 1, crateFreq: 0.7, crateSpeed: 0.25,
    noise: 0.6, noiseFreq: 0.04, noiseSpeed: 0.08,
    warp: 1.5, warpFreq: 0.08, warpSpeed: 0.05,
    flowX: 0, flowZ: 0.3, speed: 1,
    segments: 240, size: 140, shade: 0, fog: 0, fogStart: 0,
    grain: 0.34, grainSize: 1, grainSpeed: 1, grainColor: 0,
    fov: 59,
  },
  "Yellow / green / black": {
    colorHigh: "#fff700", colorMid: "#087a00", colorLow: "#000000", fogColor: "#000000",
    midPos: 0.45, midWidth: 0.4, bands: 1, bandShift: 0,
    amp: 1.1, ridge: 0, ridgeFreq: 0.4, ridgeAngle: 0, ridgeSpeed: 0.3,
    crate: 1, crateFreq: 1.3, crateSpeed: 0.3,
    noise: 0.25, noiseFreq: 0.05, noiseSpeed: 0.05,
    warp: 0.6, warpFreq: 0.08, warpSpeed: 0.05,
    flowX: 0, flowZ: 0.3, speed: 1,
    segments: 200, size: 140, shade: 0.25, fog: 0, fogStart: 0,
    grain: 0.05, grainSize: 1, grainSpeed: 1, grainColor: 0.2,
    fov: 55,
  },
  "Pink / olive / cyan": {
    colorHigh: "#ff1a8c", colorMid: "#8c8a1e", colorLow: "#10c8ff", fogColor: "#10c8ff",
    midPos: 0.5, midWidth: 0.26, bands: 1, bandShift: 0,
    amp: 2.4, ridge: 1, ridgeFreq: 0.75, ridgeAngle: 1.35, ridgeSpeed: 0.35,
    crate: 0.6, crateFreq: 0.55, crateSpeed: 0.15,
    noise: 0.3, noiseFreq: 0.07, noiseSpeed: 0.03,
    warp: 3.5, warpFreq: 0.05, warpSpeed: 0.03,
    flowX: 0, flowZ: 0.25, speed: 1,
    segments: 110, size: 200, shade: 0, fog: 0, fogStart: 20,
    grain: 0.035, grainSize: 1, grainSpeed: 1, grainColor: 0.3,
    fov: 45,
  },
  "Pink / blue ribbons": {
    colorHigh: "#ff66b0", colorMid: "#2e9cff", colorLow: "#7a0c1c", fogColor: "#7a0c1c",
    midPos: 0.42, midWidth: 0.4, bands: 1, bandShift: 0,
    amp: 1.0, ridge: 1, ridgeFreq: 1.9, ridgeAngle: 0.25, ridgeSpeed: 0.5,
    crate: 0, crateFreq: 0.3, crateSpeed: 0.15,
    noise: 0.15, noiseFreq: 0.05, noiseSpeed: 0.03,
    warp: 5, warpFreq: 0.05, warpSpeed: 0.03,
    flowX: 0, flowZ: 0.2, speed: 1,
    segments: 320, size: 120, shade: 0.1, fog: 0, fogStart: 20,
    grain: 0.05, grainSize: 1, grainSpeed: 1, grainColor: 0.2,
    fov: 45,
  },
  "Magenta haze": {
    colorHigh: "#ff14f0", colorMid: "#ff5fb4", colorLow: "#10d6dc", fogColor: "#10d6dc",
    midPos: 0.5, midWidth: 0.45, bands: 1, bandShift: 0,
    amp: 2.2, ridge: 0.2, ridgeFreq: 0.3, ridgeAngle: 0, ridgeSpeed: 0.3,
    crate: 1, crateFreq: 0.7, crateSpeed: 0.25,
    noise: 0.6, noiseFreq: 0.04, noiseSpeed: 0.08,
    warp: 1.5, warpFreq: 0.08, warpSpeed: 0.05,
    flowX: 0, flowZ: 0.3, speed: 1,
    segments: 240, size: 140, shade: 0, fog: 0.012, fogStart: 25,
    grain: 0.05, grainSize: 1, grainSpeed: 1, grainColor: 0.2,
    fov: 55,
  },
  "Purple bumps": {
    colorHigh: "#8c8a14", colorMid: "#8a2cff", colorLow: "#2e8c5a", fogColor: "#6a3fd0",
    midPos: 0.45, midWidth: 0.4, bands: 1, bandShift: 0,
    amp: 1.1, ridge: 0, ridgeFreq: 0.4, ridgeAngle: 0, ridgeSpeed: 0.3,
    crate: 1, crateFreq: 1.3, crateSpeed: 0.3,
    noise: 0.25, noiseFreq: 0.05, noiseSpeed: 0.05,
    warp: 0.6, warpFreq: 0.08, warpSpeed: 0.05,
    flowX: 0, flowZ: 0.3, speed: 1,
    segments: 200, size: 140, shade: 0.25, fog: 0.02, fogStart: 14,
    grain: 0.05, grainSize: 1, grainSpeed: 1, grainColor: 0.2,
    fov: 55,
  },
};

export type PresetName = keyof typeof presetLooks;
export const PRESETS = Object.keys(presetLooks) as PresetName[];
const FIRST: PresetName = "Magenta / black / white";

/** Outside the presets, so switching a look keeps them. */
const pointer = {
  interact: true, hoverLift: 0.8, hoverRadius: 5, hoverSwirl: 0.01, hoverColor: 0.15, follow: 0.12,
  clickRipples: true, trail: 0.12, trailSpacing: 3,
  rippleAmp: 0.71, rippleSpeed: 3.1, rippleWave: 4.4, rippleDecay: 2.51,
};

/* --------------------------------------------------------------- world */

export type Formation = "globe" | "helix" | "wall" | "sea";

const world = {
  /* the works */
  formation: "wall" as Formation,
  globeX: -1, globeY: 23.5, globeZ: -10,
  /** The globe's radius, in the lattice's units. */
  radius: 9.3,
  workSize: 1.31,
  explode: 1.19,
  disorder: 0,
  spin: -32,
  tilt: 29,
  /** How visible a work is from behind, seen from outside. */
  backs: 0.5,

  /* the traveller */
  /** Seen from behind, as a figure; otherwise through its eyes. */
  third: true,
  /** How far behind, and how tall it is. */
  camera: 6.4,
  stature: 13.7,
  walk: true,
  solid: true,
  travel: 17,
  gravity: 16,

  /* reality */
  time: 0.52,
  well: -0.8,
  shadow: 0.27,
  horizon: 205,
  hue: 0,
  negative: false,
  pixels: 1,
  levels: 32,
};

export type Settings = typeof presetLooks[PresetName] & typeof pointer & typeof world & { preset: PresetName; paused: boolean };

/**
 * Where the world opens: the camera, degrees, as the `view` of Copy settings
 * gives it. The direction frank sent, 45 further back, to take in the whole wall.
 */
export const START = { x: 9.6, y: 16.57, z: 100, heading: 354.37, pitch: -2.75 };
/** What START was chosen for; with any of it changed, Home frames the works afresh. */
export const isAsStarted = () =>
  (["formation", "globeX", "globeY", "globeZ", "radius", "workSize", "explode"] as const).every((k) => settings[k] === start[k]);

const defaults = (): Settings => ({ preset: FIRST, paused: false, ...presetLooks[FIRST], ...pointer, ...world });

export type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
export type SwitchKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
export type ColorKey = "colorHigh" | "colorMid" | "colorLow" | "fogColor";

/* ------------------------------------------------------- the panel's rows */

export type Row =
  | { kind: "slider"; key: NumberKey; label: string; min: number; max: number; step: number }
  | { kind: "switch"; key: SwitchKey; label: string }
  | { kind: "color"; key: ColorKey; label: string };

export interface Group { title: string; rows: Row[] }

const n = (key: NumberKey, min: number, max: number, step: number, label: string): Row => ({ kind: "slider", key, label, min, max, step });
const sw = (key: SwitchKey, label: string): Row => ({ kind: "switch", key, label });
const col = (key: ColorKey, label: string): Row => ({ kind: "color", key, label });

export const LATTICE: Group[] = [
  { title: "Colours", rows: [
    col("colorHigh", "Peaks"), col("colorMid", "Middle band"), col("colorLow", "Valleys"), col("fogColor", "Background"),
    n("midPos", 0, 1, 0.005, "Band position"), n("midWidth", 0.005, 0.6, 0.005, "Band softness"),
    n("bands", 1, 12, 0.1, "Band repeats"), n("bandShift", -1, 1, 0.01, "Band shift"),
  ] },
  { title: "Waves", rows: [
    n("amp", 0, 8, 0.01, "Amplitude"),
    n("ridge", 0, 1, 0.01, "Ridges mix"), n("ridgeFreq", 0.02, 3, 0.005, "Ridge frequency"), n("ridgeAngle", 0, 3.14, 0.01, "Ridge angle"),
    n("crate", 0, 1, 0.01, "Bumps mix"), n("crateFreq", 0.02, 3, 0.005, "Bump frequency"),
    n("noise", 0, 1, 0.01, "Noise mix"), n("noiseFreq", 0.005, 1, 0.005, "Noise frequency"),
    n("warp", 0, 12, 0.05, "Warp amount"), n("warpFreq", 0.005, 0.5, 0.005, "Warp frequency"),
  ] },
  { title: "Motion", rows: [
    n("speed", 0, 4, 0.01, "Global speed"), sw("paused", "Pause"),
    n("ridgeSpeed", -3, 3, 0.01, "Ridge speed"), n("crateSpeed", -3, 3, 0.01, "Bump speed"),
    n("noiseSpeed", -1, 1, 0.005, "Noise speed"), n("warpSpeed", -1, 1, 0.005, "Warp speed"),
    n("flowX", -3, 3, 0.01, "Flow sideways"), n("flowZ", -3, 3, 0.01, "Flow forward"),
  ] },
  { title: "Mesh and look", rows: [
    n("segments", 8, 600, 1, "Mesh detail"), n("size", 20, 300, 1, "Plane size"),
    n("shade", 0, 1, 0.01, "Shading"), n("fog", 0, 0.1, 0.0005, "Fog density"), n("fogStart", 0, 80, 0.5, "Fog start"),
  ] },
  { title: "Mouse and touch", rows: [
    sw("interact", "Enabled"),
    n("hoverLift", -4, 4, 0.01, "Hover lift"), n("hoverRadius", 0.5, 30, 0.1, "Hover radius"),
    n("hoverSwirl", -6, 6, 0.01, "Hover swirl"), n("hoverColor", -1, 1, 0.01, "Hover colour"),
    n("follow", 0.01, 1, 0.01, "Follow speed"),
    sw("clickRipples", "Click ripples"),
    n("trail", 0, 1, 0.01, "Trail ripples"), n("trailSpacing", 0.5, 15, 0.1, "Trail spacing"),
    n("rippleAmp", 0, 3, 0.01, "Ripple strength"), n("rippleSpeed", 0.5, 40, 0.1, "Ripple speed"),
    n("rippleWave", 0.3, 12, 0.05, "Ripple length"), n("rippleDecay", 0, 4, 0.01, "Ripple fade"),
  ] },
  { title: "Grain", rows: [
    n("grain", 0, 0.5, 0.005, "Amount"), n("grainSize", 1, 6, 0.5, "Size"),
    n("grainSpeed", 0, 1, 0.01, "Flicker"), n("grainColor", 0, 1, 0.01, "Colour noise"),
  ] },
];

export const FORMATIONS: { key: Formation; label: string }[] = [
  { key: "globe", label: "Globe" }, { key: "helix", label: "Helix" }, { key: "wall", label: "Wall" }, { key: "sea", label: "Afloat" },
];

export const GLOBE: Group[] = [
  { title: "Form", rows: [
    n("radius", 1, 60, 0.1, "Radius"), n("workSize", 0.1, 3, 0.01, "Work size"),
    n("explode", 0.2, 6, 0.01, "Explode"), n("disorder", 0, 1, 0.01, "Disorder"),
    n("spin", -90, 90, 1, "Spin"), n("tilt", -90, 90, 1, "Axis tilt"), n("backs", 0, 1, 0.01, "Far side"),
  ] },
  { title: "Position", rows: [
    n("globeX", -200, 200, 0.5, "Globe X"), n("globeY", -20, 100, 0.5, "Globe Y"), n("globeZ", -200, 200, 0.5, "Globe Z"),
  ] },
];

export const REALITY: Group[] = [
  { title: "Body", rows: [
    sw("third", "Third person"), n("camera", 2.5, 40, 0.1, "Camera distance"), n("stature", 0.4, 30, 0.1, "Body size"),
  ] },
  { title: "Physics", rows: [
    n("time", 0, 5, 0.01, "Time"), n("gravity", -4, 40, 0.5, "Gravity"),
    n("well", -12, 12, 0.1, "Globe pull"), sw("solid", "Solid ground"),
  ] },
  { title: "Optics", rows: [
    n("fov", 15, 110, 1, "Field of view"), n("horizon", 40, 500, 5, "Horizon"), n("shadow", 0, 1, 0.01, "Globe shadow"),
    n("hue", 0, 360, 1, "Hue shift"), sw("negative", "Negative"),
    n("pixels", 1, 16, 1, "Pixel size"), n("levels", 2, 32, 1, "Colour levels"),
  ] },
];

/* --------------------------------------------------------------- store */

const STORE = "gallery-world-v1";
/** The object world.ts reads. Always the same one. */
export const settings: Settings = defaults();
const listeners = new Set<() => void>();
const start = defaults();
let version = 0;
let timer = 0;

const save = () => {
  // A slider writes many times a second, storage is slow: once it rests.
  window.clearTimeout(timer);
  timer = window.setTimeout(() => {
    try { localStorage.setItem(STORE, JSON.stringify(settings)); } catch { /* private mode */ }
  }, 300);
};

/**
 * How you stand and how far you had zoomed out are the visit's, not the world's:
 * every visit opens the same way (frank).
 */
const PASSING = new Set<string>(["walk", "third", "camera"] satisfies (keyof Settings)[]);

/** Bring back what was set last time; anything unknown or of the wrong type is left out. */
export function restore() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE) ?? "null") as Record<string, unknown> | null;
    if (!saved) return;
    const now = settings as unknown as Record<string, unknown>;
    for (const [k, v] of Object.entries(saved)) if (k in now && !PASSING.has(k) && typeof now[k] === typeof v) now[k] = v;
    if (!(settings.preset in presetLooks)) settings.preset = FIRST;
    if (!FORMATIONS.some((f) => f.key === settings.formation)) settings.formation = "globe";
    tell();
  } catch { /* nothing usable */ }
}

const tell = () => { version++; for (const l of listeners) l(); };

export function change(patch: Partial<Settings>) {
  Object.assign(settings, patch);
  save();
  tell();
}
export const applyPreset = (preset: PresetName) => change({ preset, ...presetLooks[preset] });
export const reset = () => change(defaults());

/** For useSyncExternalStore. */
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getVersion = () => version;
