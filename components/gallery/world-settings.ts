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

/* ----------------------------------------------------------- character */

/** You in the third person: 1 is as designed, for whatever has no unit. Read by body.ts, world-paint.ts and world.ts. */
const character = {
  /* build */
  build: 1, muscle: 0.7, melt: 1.15, shoulders: 0.9, chest: 1, belly: 0, waist: 1, hips: 1, torso: 1, neck: 1,
  armLength: 1, armThick: 1, hand: 1, legLength: 1, legThick: 1, foot: 1,
  /* head and face */
  head: 1.38, headLong: 1, brow: 0.4, eyes: 1, nose: 1, cheeks: 1, lips: 1, smile: 1, jaw: 1, chin: 1, eyeInk: "#07080d",
  /* its bottom, in two halves: how big, how far out, how high, how far apart, how much it wobbles */
  butt: 1, buttOut: 1, buttLift: 0, buttSplit: 1, wobble: 1,
  /* metal */
  skin: "#f3f9ff",
  /** Mirror (1) or matt (0); how hard its darks and lights are; the lamps; how much of the lattice's colour it takes on. */
  shine: 1, contrast: 1, lamps: 1, tinge: 0.16, outline: 1, rainbow: 0, glow: 0,
  liquid: 0, liquidSize: 1, liquidSpeed: 1,
  /* how it runs: shares of the travel speed, then how quickly it picks it up and turns, per second */
  run: 0.42, sprint: 0.8, legs: 5, pivot: 9,
  stride: 1, knees: 1, arms: 1, elbows: 1, lean: 1, twist: 1, bounce: 1,
  /* how it jumps and flies */
  jump: 8, steer: 1.2, landing: 1, breath: 1,
  /** How far its fingers are closed. */
  curl: 1,
  /** Sits down cross-legged to fly; otherwise it flies stretched out. */
  yogi: true,
  lift: 9, drift: 2.6,
  /* the camera: the point it looks at, in statures over the feet; how it swings round behind you; how closely it keeps up */
  aim: 1.15, chase: 1.1, steady: 1,
};
export type Character = typeof character;

/** Whole characters, each what it changes from `character`, which is Silver. */
const bodies = {
  // frank's own, from the panel (Dec 30): how the world opens.
  Pink: {
    waist: 1.24, hips: 1.01, legThick: 1.08,
    head: 2.57, headLong: 1.24, eyes: 2.2, nose: 0, lips: 0, smile: 0.4, jaw: 0, chin: 0, eyeInk: "#000000",
    butt: 1.44, buttOut: -1, buttLift: -0.34, buttSplit: 0.63, wobble: 2.32,
    skin: "#ffbdbd", shine: 0.07, contrast: 0.73, lamps: 0, tinge: 0.06, outline: 0, rainbow: 0.42,
    liquid: 0.71, liquidSize: 0.99, liquidSpeed: 1.39,
    run: 1, sprint: 2.69, stride: 1.72, knees: 2.16, arms: 2.18, elbows: 1.08, lean: 0, twist: 1.46, bounce: 2.35,
    jump: 7.6, curl: 0.37,
  },
  Silver: {},
  Gold: { skin: "#ffc637", tinge: 0.06, contrast: 1.15 },
  "Black oil": { skin: "#3a3a48", liquid: 0.6, liquidSize: 1.4, rainbow: 0.3, melt: 1.4, lamps: 1.8, contrast: 1.2, tinge: 0.05 },
  Giant: {
    build: 1.1, muscle: 2.1, shoulders: 1.3, chest: 1.28, armThick: 1.3, hand: 1.35, legThick: 1.1, head: 1.05, neck: 0.8, chin: 2, jaw: 2.5, brow: 2, eyes: 0.8, smile: -0.6, butt: 1.35, wobble: 1.5,
    legs: 3, pivot: 5, bounce: 1.5, landing: 1.8, arms: 1.2,
  },
  Toy: {
    head: 2.3, eyes: 1.15, cheeks: 1.3, smile: 1.5, butt: 1.3, wobble: 2, legLength: 0.6, armLength: 0.75, hand: 1.5, foot: 1.5, belly: 0.5, muscle: 0.3, build: 1.05, skin: "#ff8fd0", shine: 0.6,
    bounce: 2.4, knees: 1.5, arms: 1.5, legs: 8, pivot: 14, jump: 11,
  },
  Stick: { build: 0.5, muscle: 0.4, armLength: 1.35, legLength: 1.35, neck: 1.8, head: 1.3, hand: 1.5, foot: 1.4, butt: 0.7, twist: 1.6, stride: 1.15 },
  Melting: { melt: 2.2, liquid: 1.1, liquidSize: 1.7, liquidSpeed: 0.8, tinge: 0.25, smile: -1, lean: 0.5, elbows: 0.4, knees: 0.6 },
} satisfies Record<string, Partial<Character>>;
export type BodyName = keyof typeof bodies;
export const BODIES = Object.keys(bodies) as BodyName[];
const FIRST_BODY: BodyName = "Pink";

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
  camera: 8.985,
  stature: 9.5,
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

export type Settings = typeof presetLooks[PresetName] & typeof pointer & typeof world & Character & { preset: PresetName; body: BodyName; paused: boolean };

/**
 * Where the world opens: the camera, degrees, as the `view` of Copy settings
 * gives it. Exactly as frank sent it (Dec 30).
 */
export const START = { x: 1.28, y: 15.46, z: -100.77, heading: 183.79, pitch: -7.62 };
/** What START was chosen for; with any of it changed, Home frames the works afresh. */
export const isAsStarted = () =>
  (["formation", "globeX", "globeY", "globeZ", "radius", "workSize", "explode"] as const).every((k) => settings[k] === start[k]);

const defaults = (): Settings => ({ preset: FIRST, body: FIRST_BODY, paused: false, ...character, ...bodies[FIRST_BODY], ...presetLooks[FIRST], ...pointer, ...world });

export type NumberKey = { [K in keyof Settings]: Settings[K] extends number ? K : never }[keyof Settings];
export type SwitchKey = { [K in keyof Settings]: Settings[K] extends boolean ? K : never }[keyof Settings];
export type ColorKey = "colorHigh" | "colorMid" | "colorLow" | "fogColor" | "skin" | "eyeInk";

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

/** The Body page. The first four groups are what Random plays with. */
export const CHARACTER: Group[] = [
  { title: "Build", rows: [
    n("stature", 0.4, 30, 0.1, "Size"), n("build", 0.3, 2.2, 0.01, "Weight"), n("muscle", 0, 3, 0.01, "Muscle"), n("melt", 0.1, 4, 0.01, "Melt together"),
    n("shoulders", 0.5, 2, 0.01, "Shoulders"), n("chest", 0.5, 2, 0.01, "Chest"), n("belly", 0, 2, 0.01, "Belly"), n("waist", 0.4, 2, 0.01, "Waist"),
    n("hips", 0.5, 2.2, 0.01, "Hips"), n("torso", 0.6, 2, 0.01, "Torso length"), n("neck", 0.2, 4, 0.01, "Neck length"),
    n("armLength", 0.4, 2.2, 0.01, "Arm length"), n("armThick", 0.4, 2.5, 0.01, "Arm thickness"), n("hand", 0.4, 3.5, 0.01, "Hands"),
    n("legLength", 0.4, 2.2, 0.01, "Leg length"), n("legThick", 0.4, 2.2, 0.01, "Leg thickness"), n("foot", 0.4, 3.5, 0.01, "Feet"),
  ] },
  { title: "Butt", rows: [
    n("butt", 0.3, 2.5, 0.01, "Butt size"), n("buttOut", -1, 4, 0.01, "Sticks out"), n("buttLift", -1, 1.5, 0.01, "Lift"),
    n("buttSplit", 0, 3, 0.01, "Apart"), n("wobble", 0, 4, 0.01, "Wobble"),
  ] },
  { title: "Head and face", rows: [
    n("head", 0.4, 4, 0.01, "Head size"), n("headLong", 0.6, 2, 0.01, "Head height"),
    n("brow", 0, 3, 0.01, "Brow"), n("eyes", 0, 2.2, 0.01, "Eyes"), n("nose", 0, 5, 0.01, "Nose"),
    n("cheeks", 0, 3, 0.01, "Cheeks"), n("lips", 0, 3, 0.01, "Lips"), n("smile", -2, 3, 0.01, "Smile"), n("jaw", 0, 4, 0.01, "Jawline"), n("chin", 0, 4, 0.01, "Chin"),
    col("eyeInk", "Eye colour"),
  ] },
  { title: "Metal", rows: [
    col("skin", "Colour"), n("shine", 0, 1, 0.01, "Mirror"), n("contrast", 0, 2, 0.01, "Contrast"), n("lamps", 0, 3, 0.01, "Highlights"),
    n("tinge", 0, 1, 0.01, "Lattice colour"), n("outline", 0, 1, 0.01, "Dark outline"), n("rainbow", 0, 1, 0.01, "Rainbow"), n("glow", 0, 1.5, 0.01, "Glow"),
    n("liquid", 0, 3, 0.01, "Liquid waves"), n("liquidSize", 0.4, 4, 0.01, "Wave size"), n("liquidSpeed", 0, 5, 0.01, "Wave speed"),
  ] },
  { title: "Running", rows: [
    n("run", 0.05, 2, 0.01, "Run speed"), n("sprint", 0.1, 4, 0.01, "Sprint speed"), n("legs", 0.5, 15, 0.1, "Acceleration"), n("pivot", 1, 25, 0.1, "Turning"),
    n("stride", 0.4, 2, 0.01, "Stride length"), n("knees", 0, 2.5, 0.01, "Knee lift"), n("arms", 0, 2.5, 0.01, "Arm swing"), n("elbows", 0, 1.8, 0.01, "Elbow bend"),
    n("lean", -2, 4, 0.01, "Lean"), n("twist", 0, 4, 0.01, "Body twist"), n("bounce", 0, 5, 0.01, "Bounce"), n("curl", 0, 1.4, 0.01, "Finger curl"),
  ] },
  { title: "Jumping and flying", rows: [
    n("jump", 1, 40, 0.1, "Jump power"), n("steer", 0, 8, 0.1, "Steering in the air"), n("landing", 0, 2.5, 0.01, "Landing crouch"),
    sw("yogi", "Fly sitting down"), n("lift", 0, 40, 0.5, "Lift off"), n("drift", 0.3, 12, 0.1, "Flight grip"), n("breath", 0, 6, 0.01, "Breathing and hover"),
  ] },
  { title: "Camera", rows: [
    sw("third", "Third person"), n("camera", 1, 40, 0.1, "Distance"), n("aim", 0, 2.5, 0.01, "Height"),
    n("chase", 0, 6, 0.05, "Turns behind him"), n("steady", 0.1, 3, 0.01, "Keeps up"),
  ] },
];

export const REALITY: Group[] = [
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
    if (!(settings.body in bodies)) settings.body = FIRST_BODY;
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
export const applyBody = (body: BodyName) => change({ body, ...character, ...bodies[body] });
/** Somebody nobody has seen: build, face and metal part of the way from as designed to anything at all. */
export function randomBody() {
  const patch: Record<string, unknown> = {};
  for (const r of CHARACTER.slice(0, 4).flatMap((g) => g.rows)) {
    if (r.key === "stature") continue;
    if (r.kind === "slider") {
      const from = character[r.key as keyof Character] as number, to = r.min + Math.random() * (r.max - r.min);
      const v = from + (to - from) * Math.random() * 0.75;
      patch[r.key] = Number((Math.round(v / r.step) * r.step).toFixed(4));
    } else if (r.kind === "color") patch[r.key] = `#${[0, 0, 0].map(() => Math.round(70 + Math.random() * 185).toString(16)).join("")}`;
  }
  change(patch as Partial<Settings>);
}
export const reset = () => change(defaults());

/** For useSyncExternalStore. */
export const subscribe = (l: () => void) => { listeners.add(l); return () => { listeners.delete(l); }; };
export const getVersion = () => version;
