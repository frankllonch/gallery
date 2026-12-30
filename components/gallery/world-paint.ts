/**
 * Paints the world on one WebGL2 canvas: the sky, the lattice for a floor, and
 * the works.
 *
 * The lattice is frank's wavy shader (graphicalexperiments/wavy-shader): the
 * GLSL of `HEIGHT` and `GROUND_FRAG` is his, moved from three.js to plain
 * WebGL2, and so is the mesh, same cells and same diagonals. There it is a
 * square seen from above; here the mesh travels with the camera in whole
 * cells, so every vertex is where it would be on an endless one. What was
 * added is marked "ours".
 *
 * A work is a small texture, made ahead of time, one per frame, decoded off
 * the main thread. world.ts decides where everything goes; this only paints it.
 */

import { BONES, PARTS, type Figure } from "./body";
import type { Settings } from "./world-settings";

export type Vec = [number, number, number];

/** One work to paint: its middle and its two whole edges, right and up, in the world. */
export interface Paint {
  key: string;
  c: Vec;
  x: Vec;
  y: Vec;
  /** CSS size, px, for what is drawn on it in px. */
  w: number;
  h: number;
  alpha: number;
  /** 0 to 1: softened under the pointer. */
  soft: number;
  /** Outlined, for the keyboard. */
  ring: boolean;
  /** Has the shop's red dot. */
  dot: boolean;
  /** 0 in the world, 1 in the lightbox: over everything, and as it really is. */
  out: number;
}

/** Where the picture is taken from. */
export interface Eye {
  at: Vec;
  right: Vec;
  up: Vec;
  ahead: Vec;
  /** Half the height of the view, one unit ahead. */
  tan: number;
  /** The stage, px, and the middle of the view on it. */
  w: number;
  h: number;
  cx: number;
  cy: number;
}

/** What moves on its own, next to the settings. */
export interface Scene {
  time: number;
  clock: number;
  /** x, z, presence. */
  pointer: Vec;
  /** x, z, start, strength: four numbers each. */
  ripples: Float32Array;
  /** The globe's middle and how far its works reach. */
  globe: { c: Vec; r: number };
  /** You, when you can be seen, and your shadow: x, z, size, strength. */
  body: Figure | null;
  bodyShadow: readonly [number, number, number, number];
  dim: number;
  dimTo: Vec;
  ink: Vec;
}

/** Texture height, px: enough for a work zoomed right in; less on a phone, where they are smaller. */
const texHeight = () => (Math.min(window.innerWidth, window.innerHeight) < 600 ? 512 : 768);
/** ms: a work whose texture arrives late fades in instead of popping. */
const ARRIVE = 250;


/* ------------------------------------------------------------- shaders */

/** The height of the ground. world.ts has the same in TypeScript (`ground.ts`): change both. */
const HEIGHT = `
uniform float uTime;
uniform float uAmp;
uniform float uRidge, uRidgeFreq, uRidgeAngle, uRidgeSpeed;
uniform float uCrate, uCrateFreq, uCrateSpeed;
uniform float uNoise, uNoiseFreq, uNoiseSpeed;
uniform float uWarp, uWarpFreq, uWarpSpeed;
uniform vec2  uFlow;
// pointer / touch interaction (world xz). uPointer.z = how present the pointer is (0..1)
uniform vec3  uPointer;
uniform float uHoverLift, uHoverRadius, uHoverSwirl;
#define MAX_RIPPLES 12
uniform vec4  uRipples[MAX_RIPPLES]; // x, z, start time, strength
uniform float uClock, uRippleAmp, uRippleSpeed, uRippleWave, uRippleDecay;

vec3 mod289(vec3 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
vec2 mod289(vec2 x){ return x - floor(x * (1.0/289.0)) * 289.0; }
vec3 permute(vec3 x){ return mod289(((x*34.0)+1.0)*x); }
float snoise(vec2 v){
  const vec4 C = vec4(0.211324865405187, 0.366025403784439, -0.577350269189626, 0.024390243902439);
  vec2 i = floor(v + dot(v, C.yy));
  vec2 x0 = v - i + dot(i, C.xx);
  vec2 i1 = (x0.x > x0.y) ? vec2(1.0, 0.0) : vec2(0.0, 1.0);
  vec4 x12 = x0.xyxy + C.xxzz;
  x12.xy -= i1;
  i = mod289(i);
  vec3 p = permute(permute(i.y + vec3(0.0, i1.y, 1.0)) + i.x + vec3(0.0, i1.x, 1.0));
  vec3 m = max(0.5 - vec3(dot(x0,x0), dot(x12.xy,x12.xy), dot(x12.zw,x12.zw)), 0.0);
  m = m*m; m = m*m;
  vec3 x = 2.0 * fract(p * C.www) - 1.0;
  vec3 h = abs(x) - 0.5;
  vec3 ox = floor(x + 0.5);
  vec3 a0 = x - ox;
  m *= 1.79284291400159 - 0.85373472095314 * (a0*a0 + h*h);
  vec3 g;
  g.x = a0.x * x0.x + h.x * x0.y;
  g.yz = a0.yz * x12.xz + h.yz * x12.yw;
  return 130.0 * dot(m, g);
}

float hoverMask(vec2 p){
  vec2 d = p - uPointer.xy;
  return uPointer.z * exp(-dot(d, d) / (uHoverRadius * uHoverRadius));
}

float ripples(vec2 p){
  float h = 0.0;
  for (int i = 0; i < MAX_RIPPLES; i++) {
    vec4 r = uRipples[i];
    float age = uClock - r.z;
    if (r.w <= 0.0 || age < 0.0) continue;
    float x = length(p - r.xy) - age * uRippleSpeed; // distance behind the expanding front
    float env = exp(-x * x / (uRippleWave * uRippleWave * 2.0)) * exp(-age * uRippleDecay);
    h += r.w * sin(x * 6.2831853 / uRippleWave) * env;
  }
  return h * uRippleAmp;
}

// the globe's pull on the ground (ours): xz, strength, reach
uniform vec4  uWell;
float well(vec2 p){
  vec2 d = p - uWell.xy;
  return uWell.z * exp(-dot(d, d) / (uWell.w * uWell.w));
}

float baseField(vec2 p);
// Returns the field in roughly -1..1 (before amplitude), plus pointer effects.
float field(vec2 p){
  float m = hoverMask(p);
  // swirl: twist the pattern around the pointer
  vec2 d = p - uPointer.xy;
  float a = uHoverSwirl * m;
  vec2 ps = uPointer.xy + mat2(cos(a), sin(a), -sin(a), cos(a)) * d;
  return baseField(ps) + uHoverLift * m + ripples(p);
}

float baseField(vec2 p){
  p += uFlow * uTime;
  float t = uTime;
  // domain warp: bends straight ridges into ribbons
  vec2 w = vec2(
    snoise(p * uWarpFreq + vec2(0.0, t * uWarpSpeed)),
    snoise(p * uWarpFreq + vec2(37.2, -t * uWarpSpeed) + 11.7));
  p += uWarp * w;
  vec2 dir = vec2(cos(uRidgeAngle), sin(uRidgeAngle));
  float ridge = sin(dot(p, dir) * uRidgeFreq + t * uRidgeSpeed);
  float crate = sin(p.x * uCrateFreq + t * uCrateSpeed) * sin(p.y * uCrateFreq - t * uCrateSpeed * 0.7);
  float n = snoise(p * uNoiseFreq + vec2(t * uNoiseSpeed, -t * uNoiseSpeed * 0.6));
  float total = uRidge + uCrate + uNoise;
  return (uRidge * ridge + uCrate * crate + uNoise * n) / max(total, 1e-4);
}
`;

/** What happens to every colour on its way to the screen (ours): the panel's Optics, and the dimming behind an open work. */
const FINISH = `
uniform float uHue, uNegative, uLevels, uDim;
uniform vec3 uDimTo;
vec3 toScreen(vec3 c) { // linear to sRGB, as three.js writes it
  c = max(c, 0.0);
  return mix(pow(c, vec3(0.41666)) * 1.055 - 0.055, c * 12.92, vec3(lessThanEqual(c, vec3(0.0031308))));
}
float bayer(vec2 q) { q = floor(q); return fract(q.x * 0.5 + q.y * q.y * 0.75); }
vec3 finish(vec3 c) {
  if (uHue != 0.0) {
    const vec3 k = vec3(0.57735);
    c = c * cos(uHue) + cross(k, c) * sin(uHue) + k * dot(k, c) * (1.0 - cos(uHue));
  }
  c = mix(c, 1.0 - c, uNegative);
  if (uLevels < 31.5) {
    vec2 q = floor(gl_FragCoord.xy); // ordered dither, 4 x 4
    float d = bayer(q * 0.5) * 0.25 + bayer(q);
    c = floor(clamp(c, 0.0, 1.0) * (uLevels - 1.0) + d) / (uLevels - 1.0);
  }
  return mix(clamp(c, 0.0, 1.0), uDimTo, uDim);
}
`;

const SKY_VERT = `#version 300 es
void main() { gl_Position = vec4(vec2(gl_VertexID & 1, gl_VertexID >> 1) * 4.0 - 1.0, 1.0, 1.0); }`;
const SKY_FRAG = `#version 300 es
precision highp float;
${FINISH}
uniform vec3 uFogColor;
out vec4 color;
void main() { color = vec4(finish(toScreen(uFogColor)), 1.0); }`;

const GROUND_VERT = `#version 300 es
precision highp float;
${HEIGHT}
uniform mat4 uView;
uniform vec3 uAhead, uCam;
uniform vec2 uCorner;
uniform float uCell;
uniform int uSide;
out vec2 vPlane;
out float vViewDist;
void main(){
  vPlane = uCorner + vec2(gl_VertexID % uSide, gl_VertexID / uSide) * uCell;
  vec3 world = vec3(vPlane.x, field(vPlane) * uAmp + well(vPlane), vPlane.y);
  vViewDist = dot(world - uCam, uAhead);
  gl_Position = uView * vec4(world - uCam, 1.0);
}`;

const GROUND_FRAG = `#version 300 es
precision highp float;
${HEIGHT}
${FINISH}
uniform vec3 uColorHigh, uColorMid, uColorLow, uFogColor;
uniform float uMidPos, uMidWidth, uBands, uBandShift;
uniform float uHoverColor;
uniform float uShade, uFog, uFogStart, uGrain, uGrainSize, uGrainSpeed, uGrainColor;
in vec2 vPlane;
in float vViewDist;
uniform vec4 uGlobe, uBody;
uniform float uReach;
uniform vec2 uEye;
out vec4 color;

float hash(vec2 p){
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}

vec3 ramp(float t){
  // low -> mid -> high, with the mid band centred on uMidPos
  float a = smoothstep(uMidPos - uMidWidth, uMidPos, t);
  float b = smoothstep(uMidPos, uMidPos + uMidWidth, t);
  return mix(mix(uColorLow, uColorMid, a), uColorHigh, b);
}

void main(){
  float h = field(vPlane);
  float t = h * 0.5 + 0.5 + uHoverColor * hoverMask(vPlane);
  // optional repeated bands (triangle wave) for contour-line looks
  float tb = t * uBands + uBandShift;
  t = uBands > 1.001 ? abs(fract(tb * 0.5) * 2.0 - 1.0) : clamp(tb, 0.0, 1.0);
  vec3 col = ramp(t);

  // soft directional shading from the analytic-ish normal
  if (uShade > 0.0) {
    float e = 0.02;
    float hx = field(vPlane + vec2(e, 0.0)) - h;
    float hz = field(vPlane + vec2(0.0, e)) - h;
    vec3 n = normalize(vec3(-hx * uAmp / e, 1.0, -hz * uAmp / e));
    float l = dot(n, normalize(vec3(0.4, 0.8, 0.45)));
    col *= mix(1.0, 0.35 + 0.75 * l, uShade);
  }

  // the globe's shadow (ours)
  vec2 gd = (vPlane - uGlobe.xy) / uGlobe.z;
  col *= 1.0 - uGlobe.w * exp(-dot(gd, gd) * 1.6);
  // and yours (ours)
  vec2 bd = (vPlane - uBody.xy) / uBody.z;
  col *= 1.0 - uBody.w * exp(-dot(bd, bd) * 2.0);

  float fog = 1.0 - exp(-max(vViewDist - uFogStart, 0.0) * uFog);
  col = mix(col, uFogColor, fog);
  // the ground has no edge: it goes into the background before the mesh ends (ours)
  float gone = smoothstep(0.55, 0.97, length(vPlane - uEye) / uReach);
  col = mix(col, uFogColor, gone);

  // film grain
  vec2 gp = floor(gl_FragCoord.xy / uGrainSize);
  float ft = floor(uTime * uGrainSpeed * 60.0);
  float g = hash(gp + ft * 17.13) - 0.5;
  vec3 gc = vec3(hash(gp + ft * 7.7 + 3.1), hash(gp + ft * 3.3 + 9.2), hash(gp + ft * 5.9 + 1.4)) - 0.5;
  col += mix(vec3(g), gc, uGrainColor) * uGrain * (1.0 - gone);

  color = vec4(finish(toScreen(col)), 1.0);
}`;

const WORK_VERT = `#version 300 es
uniform mat4 uView;
uniform vec3 uCam, X, Y, C;
out vec2 uv;
out float vDist;
void main() {
  uv = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec3 p = C + X * (uv.x - 0.5) + Y * (0.5 - uv.y) - uCam;
  vDist = length(p);
  gl_Position = uView * vec4(p, 1.0);
}`;

const WORK_FRAG = `#version 300 es
precision highp float;
${FINISH}
in vec2 uv;
in float vDist;
uniform sampler2D tex;
uniform vec2 size;
uniform vec3 ink, uFogColor;
uniform float alpha, soft, ring, dot_, uFog, uFogStart, uPlain;
out vec4 color;
void main() {
  vec4 c = texture(tex, uv);
  if (soft > 0.0) {
    vec4 s = vec4(0.0);
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854;
      s += texture(tex, uv + vec2(cos(a), sin(a)) * 2.0 / size, 1.0);
    }
    c = mix(c, s / 8.0 * 0.82, soft);
  }
  vec2 px = uv * size;
  if (dot_ > 0.5) { // .shop-dot in shop.css
    float d = length(px - vec2(size.x - 12.8, 12.8));
    c = mix(c, vec4(0.83, 0.0, 0.0, 1.0), 1.0 - smoothstep(4.3, 5.3, d));
  }
  vec2 e = min(px, size - px);
  if (ring > 0.5 && min(e.x, e.y) < 3.0) c = vec4(ink, 1.0);
  float fog = 1.0 - exp(-max(vDist - uFogStart, 0.0) * uFog);
  vec3 seen = finish(mix(c.rgb, toScreen(uFogColor) * c.a, fog));
  // A work on its way to the lightbox is shown as it is.
  color = vec4(mix(seen, c.rgb, uPlain), c.a) * alpha;
}`;

/** As many limbs as the figure may have. They travel in a texture: a phone need not have room for so many uniforms. */
const LIMBS = BONES;
const GROUPS = PARTS.length;
/** Bones one ray can come close to. */
const NEAR = 96;
/**
 * The figure has no corners at all: every pixel of a box round it walks along
 * its ray to the surface where the limbs melt into each other and the head.
 * Everything is measured from the camera, in the figure's own units. It is
 * polished silver: what you see on it is the sky, two lamps and the ground, the
 * last simplified to its bumps (HEIGHT whole would need too many uniforms).
 */
const BODY_VERT = `#version 300 es
uniform mat4 uView;
uniform vec3 uLow, uHigh;
uniform float uScale;
out vec3 vRay;
void main() {
  int b = 1 << gl_VertexID; // a cube in one strip
  vec3 k = vec3((0x287a & b) != 0, (0x02af & b) != 0, (0x31e3 & b) != 0);
  vRay = mix(uLow, uHigh, k);
  gl_Position = uView * vec4(vRay * uScale, 1.0);
}`;
const BODY_FRAG = `#version 300 es
precision highp float;
${FINISH}
uniform mat4 uView;
uniform highp sampler2D uLimbs; // a limb to a row: an end and its thickness, twice; the flat way and how flat; belly, melt
uniform vec4 uGroup[${GROUPS}]; // a ball round each part of the body
uniform vec2 uSpan[${GROUPS}]; // and its limbs: from, to
uniform vec4 uSeat[2]; // the two halves of its bottom
uniform float uSplit;
uniform float uScale, uPixel; // a pixel's size, one unit away
uniform vec3 uHead, uR, uU, uF, uCam;
uniform vec3 uColorHigh, uColorMid, uColorLow, uFogColor;
uniform vec4 uWaves; // frequency, speed, warp, time
uniform vec3 uBand; // the middle colour: where, how wide; and how far one sees
uniform float uFog, uFogStart;
// The panel's Body page. Head: size, height, nose, jaw; brow, eyes, lips, chin.
uniform vec4 uHeadForm, uFace;
uniform vec2 uCute; // cheeks, smile
uniform vec3 uInk; // of its eyes
uniform vec4 uMetal; // mirror, contrast, lamps, the ground's colour in it
uniform vec4 uExtra; // outline, rainbow, glow, room round the head
uniform vec3 uLiquid, uSkin; // waves on the skin: how high, how tight, when
in vec3 vRay;
out vec4 color;
int near[${NEAR}];
vec2 span[${NEAR}]; // where along the ray each matters
int some = 0;
bool face = false, seat = false;
vec2 faceSpan, seatSpan;
vec4 row(int i, int k) { return texelFetch(uLimbs, ivec2(k, i), 0); }
float join(float a, float b, float k) { float m = max(k - abs(a - b), 0.0) / k; return min(a, b) - m * m * m * k / 6.0; }
float carve(float a, float b, float k) { return -join(-a, b, k); }
float egg(vec3 p, vec3 r) { float k = length(p / r); return k < 0.001 ? -r.x : k * (k - 1.0) / length(p / (r * r)); }
float rod(vec3 p, vec3 a, vec3 b, float ra, float rb) { vec3 d = b - a; float h = clamp(dot(p - a, d) / dot(d, d), 0.0, 1.0); return length(p - a - d * h) - mix(ra, rb, h); }

/** Into the head's own sizes. x is not mirrored yet. */
vec3 inHead(vec3 p) {
  p = (p - uHead) / uHeadForm.x;
  return vec3(dot(p, uR), dot(p, uU) / uHeadForm.y, dot(p, uF));
}
vec3 eyeAt() { return vec3(0.034, -0.006, 0.066); }
vec3 eyeSize() { return vec3(0.0185, 0.0245, 0.0125) * max(uFace.y, 0.05); }
/** How far from the line of its mouth, seen from the front. */
float mouth(vec2 p) {
  float up = 0.0075 * uCute.y;
  p = vec2(abs(p.x), p.y + 0.0535);
  // An arc, in three straight pieces.
  vec3 a = vec3(0.0), b = vec3(0.0085, 0.16 * up, 0.0), c = vec3(0.0155, 0.52 * up, 0.0), e = vec3(0.021, up, 0.0), q = vec3(p, 0.0);
  float w = 0.0017 * sqrt(uFace.z);
  return min(rod(q, a, b, w, w), min(rod(q, b, c, w, w * 0.95), rod(q, c, e, w * 0.95, w * 0.8)));
}
/** Head and face, looking along z. Both halves are the same. */
float head(vec3 p) {
  p = inHead(p);
  p.x = abs(p.x);
  float nose = uHeadForm.z, jaw = uHeadForm.w, brow = uFace.x, lip = uFace.z, chin = uFace.w;
  float d = egg(p - vec3(0.0, 0.028, -0.008), vec3(0.083, 0.083, 0.09));
  d = join(d, egg(p - vec3(0.0, -0.032, 0.022), vec3(0.062, 0.052, 0.056)), 0.07);
  d = join(d, rod(p, vec3(0.042, -0.048, 0.004), vec3(0.012, -0.076, 0.044), 0.009 * jaw, 0.008 * jaw), 0.03); // jaw
  d = join(d, length(p - vec3(0.0, -0.072 - 0.01 * chin, 0.046 + 0.01 * chin)) - 0.01 * chin, 0.03); // chin
  d = join(d, length(p - vec3(0.036, -0.036, 0.05)) - 0.022 * uCute.x, 0.045); // cheek
  d = join(d, rod(p, vec3(0.018, 0.03, 0.078), vec3(0.046, 0.028, 0.062), 0.005 * brow, 0.004 * brow), 0.016); // brow
  d = carve(d, egg(p - eyeAt() - vec3(0.0, 0.0, 0.013), eyeSize() * 1.06), 0.006); // socket
  d = join(d, egg(p - eyeAt(), eyeSize()), 0.0015); // eye
  d = join(d, length(p - vec3(0.0, -0.026, 0.077 + 0.006 * nose)) - 0.0088 * nose, 0.014); // nose
  if (lip > 0.0) d = join(d, rod(p, vec3(0.0, -0.057, 0.072), vec3(0.01, -0.056, 0.07), 0.006 * lip, 0.004 * lip), 0.02); // under the mouth
  return d * uHeadForm.x * min(1.0, uHeadForm.y);
}

/** Limb i flowing into what there is already, d. */
float grow(float d, int i, vec3 p) {
  vec4 a = row(i, 0), b = row(i, 1);
  vec2 f = row(i, 3).xy;
  vec3 ab = b.xyz - a.xyz;
  p -= a.xyz;
  // Too far to make a difference, however flat it is.
  vec3 q = p - ab * clamp(dot(p, ab) / dot(ab, ab), 0.0, 1.0);
  float room = max(a.w, b.w) * 1.15 + f.x + f.y + max(d, 0.0);
  if (dot(q, q) > room * room) return d;
  vec4 s = row(i, 2);
  p += s.xyz * dot(p, s.xyz) * (1.0 / s.w - 1.0);
  float h = clamp(dot(p, ab) / dot(ab, ab), 0.0, 1.0);
  return join(d, (length(p - ab * h) - mix(a.w, b.w, h) - f.x * 4.0 * h * (1.0 - h)) * s.w, f.y);
}
float bottom(float d, vec3 p) {
  float two = join(distance(p, uSeat[0].xyz) - uSeat[0].w, distance(p, uSeat[1].xyz) - uSeat[1].w, uSplit);
  return join(d, two, 0.035);
}
float liquid(vec3 p) {
  if (uLiquid.x <= 0.0) return 0.0;
  vec3 q = (p - uHead) * uLiquid.y;
  return uLiquid.x * sin(q.x + uLiquid.z) * sin(q.y * 1.1 - uLiquid.z * 1.2) * sin(q.z + uLiquid.z * 0.7);
}
float body(vec3 p) {
  float d = 1e3;
  for (int j = 0; j < some; j++) d = grow(d, near[j], p);
  if (seat) d = bottom(d, p);
  if (face) d = join(d, head(p), 0.03);
  return d + liquid(p);
}
/** The same along the ray, with only what matters this far along; \`gate\` is how far to the next that does. */
float march(vec3 p, float t, out float gate) {
  float d = 1e3;
  gate = 1e3;
  for (int j = 0; j < some; j++) {
    vec2 s = span[j];
    if (t > s.y) continue;
    if (t < s.x) { gate = min(gate, s.x - t); continue; }
    d = grow(d, near[j], p);
  }
  if (seat && t <= seatSpan.y) { if (t < seatSpan.x) gate = min(gate, seatSpan.x - t); else d = bottom(d, p); }
  if (face && t <= faceSpan.y) { if (t < faceSpan.x) gate = min(gate, faceSpan.x - t); else d = join(d, head(p), 0.03); }
  return d + liquid(p);
}
/** Where a ray from the eye is inside a ball. */
bool through(vec3 ray, vec3 c, float r, out vec2 s) {
  float along = dot(c, ray), in_ = r * r - dot(c, c) + along * along;
  if (in_ <= 0.0) return false;
  in_ = sqrt(in_);
  s = vec2(along - in_, along + in_);
  return true;
}

vec3 ramp(float t) {
  float a = smoothstep(uBand.x - uBand.y, uBand.x, t), b = smoothstep(uBand.x, uBand.x + uBand.y, t);
  return mix(mix(uColorLow, uColorMid, a), uColorHigh, b);
}
/** What is seen from here that way: \`at\` in the world, \`way\` of length 1. */
vec3 around(vec3 at, vec3 way) {
  float up = way.y;
  // Sky: the page's own colour, brighter overhead; never quite black, or there would be nothing to shine.
  vec3 sky = mix(max(uFogColor, vec3(0.05, 0.065, 0.09)), max(uFogColor * 1.15, vec3(0.3, 0.36, 0.45)), smoothstep(0.1, 0.9, up));
  vec3 c = sky;
  if (up < 0.0) {
    float far = min(max(at.y, 0.2) / -up, 1e4);
    vec2 q = at.xz + way.xz * far;
    q += uWaves.z * 0.6 * vec2(sin(q.y * 0.21 + uWaves.w * 0.2), sin(q.x * 0.17 - uWaves.w * 0.17));
    float bump = sin(q.x * uWaves.x + uWaves.w * uWaves.y) * sin(q.y * uWaves.x - uWaves.w * uWaves.y * 0.7);
    bump *= 1.0 - smoothstep(2.0, 14.0, far * uWaves.x);
    // Silver first: the ground gives it its waves and a breath of its colour, no more.
    c = mix(vec3(0.05, 0.1, 0.2), vec3(0.5, 0.66, 0.84), smoothstep(0.1, 0.95, -up)) * (1.0 + 0.55 * bump);
    c = mix(c, ramp(0.55 + 0.35 * bump), uMetal.w);
    c = mix(c, sky, smoothstep(0.4, 1.0, far / uBand.z));
  }
  // The dark line of the horizon, which is what makes metal look like metal.
  c *= mix(vec3(0.03, 0.05, 0.09), vec3(1.0), smoothstep(0.0, 0.34, abs(up + 0.04)));
  // Tall soft panels all round, as in a studio: they draw the muscles.
  float panel = smoothstep(0.35, 0.95, cos(4.0 * atan(way.x, way.z) + 0.9)) * (1.0 - smoothstep(0.45, 0.8, abs(up + 0.08)));
  c = mix(c, vec3(0.86, 0.94, 1.0), panel * 0.85);
  // Two long lamps, high on either side.
  float a = dot(way, normalize(vec3(0.62, 0.55, 0.56))), b = dot(way, normalize(vec3(-0.78, 0.3, 0.55)));
  c = max(vec3(0.0), 0.42 + (c - 0.42) * uMetal.y);
  return c + uMetal.z * (vec3(1.0, 0.98, 0.95) * 2.2 * smoothstep(0.93, 0.975, a) + vec3(0.55, 0.75, 1.0) * 1.1 * smoothstep(0.95, 0.985, b));
}
void main() {
  vec3 ray = normalize(vRay);
  // Only the limbs this ray comes close to.
  float t = 1e3, end = 0.0;
  vec2 at_;
  for (int g = 0; g < ${GROUPS}; g++) {
    if (!through(ray, uGroup[g].xyz, uGroup[g].w, at_)) continue;
    for (int i = int(uSpan[g].x); i < int(uSpan[g].y) && some < ${NEAR}; i++) {
      vec4 a = row(i, 0), b = row(i, 1);
      vec2 f = row(i, 3).xy;
      vec3 c = (a.xyz + b.xyz) * 0.5;
      float r = distance(a.xyz, b.xyz) * 0.5 + max(a.w, b.w) * 1.15 + f.x + f.y + uLiquid.x + uPixel * length(c) * 1.2;
      if (!through(ray, c, r, at_)) continue;
      near[some] = i;
      span[some++] = at_;
      t = min(t, at_.x);
      end = max(end, at_.y);
    }
  }
  vec3 mid = (uSeat[0].xyz + uSeat[1].xyz) * 0.5;
  if (through(ray, mid, distance(mid, uSeat[0].xyz) + uSeat[0].w + 0.04 + uLiquid.x, seatSpan)) { seat = true; t = min(t, seatSpan.x); end = max(end, seatSpan.y); }
  if (through(ray, uHead, uExtra.w, faceSpan)) { face = true; t = min(t, faceSpan.x); end = max(end, faceSpan.y); }
  if (end <= 0.05) discard;
  t = max(t, 0.05);
  // The closest it gets, in pixels: a ray that just misses still colours its pixel a little.
  float miss = 1e3, at = t, easy = 0.92 / (1.0 + 1.4 * uLiquid.x * uLiquid.y);
  for (int i = 0; i < 80 && t < end; i++) {
    float gate, d = march(ray * t, t, gate), px = d / (uPixel * t);
    if (px < miss) { miss = px; at = t; }
    if (px < 0.15) break;
    t += min(d * easy, gate + 0.0005);
  }
  float cover = 1.0 - smoothstep(0.15, 1.1, miss);
  if (cover < 0.02) discard;
  vec3 p = ray * at;
  vec2 e = vec2(1.0, -1.0) * max(0.0018, uPixel * at * 0.75);
  vec3 n = normalize(e.xyy * body(p + e.xyy) + e.yyx * body(p + e.yyx) + e.yxy * body(p + e.yxy) + e.xxx * body(p + e.xxx));
  vec4 q = uView * vec4(p * uScale, 1.0);
  gl_FragDepth = clamp(q.z / q.w * 0.5 + 0.5, 0.0, 1.0);
  float look = clamp(-dot(n, ray), 0.0, 1.0);
  vec3 way = reflect(ray, n);
  // Its own body in the way: in the creases, and where the shine would come from.
  float open_ = clamp(body(p + n * 0.05) / 0.05, 0.0, 1.0) * 0.5 + 0.5 * clamp(body(p + n * 0.016) / 0.016, 0.0, 1.0);
  float clear_ = smoothstep(-0.02, 0.06, min(body(p + way * 0.09), body(p + way * 0.2)));
  vec3 dull = uSkin * (0.16 + 0.7 * pow(0.5 + 0.5 * dot(n, normalize(vec3(0.35, 0.85, 0.4))), 1.5));
  vec3 seen = around(p * uScale + uCam, way);
  // The lamps stay white on any colour.
  vec3 c = mix(dull, seen * mix(uSkin, vec3(1.0), 0.6 * smoothstep(1.2, 2.4, seen.g)), uMetal.x);
  vec3 oil = 0.5 + 0.5 * cos(6.2832 * (look * 1.4 + (p.y - uHead.y) * 1.1 + vec3(0.0, 0.33, 0.67)));
  c = mix(c, c * oil * 1.5 + oil * 0.12, uExtra.y);
  c = mix(vec3(0.012, 0.018, 0.03), c, mix(0.25, 1.0, clear_)) * mix(0.12, 1.0, open_ * open_);
  // A dark outline, as if drawn: it would melt into a pale sky.
  c *= mix(1.0, mix(0.06, 1.0, smoothstep(0.06, 0.4, look)), uExtra.x);
  c += uSkin * uExtra.z;
  // Its mouth, and its eyes: dark and wet, each with the same light in it.
  if (face) {
    vec3 h = inHead(p), o = vec3(abs(h.x), h.yz) - eyeAt(), z = eyeSize();
    float soft = max(0.0006, uPixel * at / uHeadForm.x * 0.7), eye = 1.0 - smoothstep(-soft, soft, egg(o, z) - 0.0012);
    if (h.z > 0.03 && uFace.z > 0.0) c = mix(c, uInk, 1.0 - smoothstep(-soft, soft, mouth(h.xy)));
    if (eye > 0.0) {
      vec2 q = vec2(h.x - sign(h.x) * eyeAt().x, o.y) / z.xy;
      vec3 wet = uInk * mix(0.7, 1.6, smoothstep(0.3, -0.9, q.y)) + seen * 0.05 * uMetal.x;
      wet += vec3(1.0) * (1.0 - smoothstep(0.24, 0.32, distance(q, vec2(-0.3, 0.42)))) + 0.5 * (1.0 - smoothstep(0.1, 0.18, distance(q, vec2(0.34, -0.4))));
      c = mix(c, wet, eye);
    }
  }
  c = mix(c, uFogColor, 1.0 - exp(-max(at * uScale - uFogStart, 0.0) * uFog));
  color = vec4(finish(toScreen(c)) * cover, cover);
}`;

/* ------------------------------------------------------------- painter */

/** A program and where its uniforms are. Setting one it does not use does nothing. */
interface Program { id: WebGLProgram; at: Record<string, WebGLUniformLocation> }
/** Puts a program to use, with what they all share set, and gives what sets the rest. */
type Ready = (p: Program) => { at: Program["at"]; one: (k: string, v: number) => void; three: (k: string, v: Vec) => void };

function program(gl: WebGL2RenderingContext, vert: string, frag: string): Program | null {
  const id = gl.createProgram();
  if (!id) return null;
  for (const [type, src] of [[gl.VERTEX_SHADER, vert], [gl.FRAGMENT_SHADER, frag]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    gl.attachShader(id, s);
  }
  gl.linkProgram(id);
  if (!gl.getProgramParameter(id, gl.LINK_STATUS)) {
    const logs = gl.getAttachedShaders(id)?.map((s) => gl.getShaderInfoLog(s)).join("\n");
    console.warn(`[world] ${gl.getProgramInfoLog(id) ?? ""}\n${logs ?? ""}`);
    return null;
  }
  const at: Program["at"] = {};
  const count = gl.getProgramParameter(id, gl.ACTIVE_UNIFORMS) as number;
  for (let i = 0; i < count; i++) {
    const name = gl.getActiveUniform(id, i)!.name;
    at[name.replace("[0]", "")] = gl.getUniformLocation(id, name)!;
  }
  return { id, at };
}

const channel = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
/** `#rrggbb` as linear light, which is what the lattice's colours are mixed in. */
const linear = (hex: string): Vec => {
  const v = parseInt(hex.slice(1), 16);
  return [channel((v >> 16) / 255), channel(((v >> 8) & 255) / 255), channel((v & 255) / 255)];
};

/** The mesh in whole cells round the camera: as many as reach the horizon, within reason. */
const MAX_CELLS = 600;

interface Texture {
  tex: WebGLTexture | null;
  /** When it first had a picture; 0 until then. */
  since: number;
  video: HTMLVideoElement | null;
  /** The video time last painted. */
  time: number;
}

export class WorldPainter {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private sky: Program | null = null;
  private ground: Program | null = null;
  private work: Program | null = null;
  private figure: Program | null = null;
  /** The figure's limbs, four texels each. */
  private limbs: WebGLTexture | null = null;
  private rows = new Float32Array(BONES * 16);
  /** Vertices along one side of the mesh the index was made for. */
  private side = 0;
  private textures = new Map<string, Texture>();
  /** Works still to be loaded, and decoded pictures still to be uploaded. */
  private uploads: (() => void)[] = [];
  private pump = 0;
  private maxAniso = 0;
  private aniso = 0;
  /** Videos are cut down here before they become textures. */
  private scratch: CanvasRenderingContext2D | null = null;
  private turn = 0;
  private els = new Map<string, HTMLElement>();
  private dead = false;
  /** Works that have their picture, or never will. */
  private settled = new Set<string>();

  /**
   * `onLost`: the graphics card took the canvas away (or gave it back).
   * `onProgress`: another work is ready to be seen, out of all asked for.
   */
  constructor(private onLost: () => void, private onProgress: (ready: number, total: number) => void) {
    this.canvas = document.createElement("canvas");
    this.canvas.className = "gal-world-canvas";
    this.canvas.setAttribute("aria-hidden", "true");
    this.canvas.addEventListener("webglcontextlost", this.lost);
    this.canvas.addEventListener("webglcontextrestored", this.restored);
    this.setup();
  }

  get ok() { return !!this.gl; }

  destroy() {
    this.dead = true;
    if (this.pump) cancelAnimationFrame(this.pump);
    this.canvas.removeEventListener("webglcontextlost", this.lost);
    this.canvas.removeEventListener("webglcontextrestored", this.restored);
    this.gl?.getExtension("WEBGL_lose_context")?.loseContext();
    this.gl = null;
    this.canvas.remove();
  }

  private lost = (e: Event) => {
    e.preventDefault();
    this.gl = null;
    this.textures.clear();
    this.uploads = [];
    this.onLost();
  };

  private restored = () => {
    this.setup();
    this.load(this.els);
    this.onLost();
  };

  private setup() {
    const gl = this.canvas.getContext("webgl2", { alpha: false, antialias: true, depth: true, powerPreference: "high-performance" });
    if (!gl) return;
    this.sky = program(gl, SKY_VERT, SKY_FRAG);
    this.ground = program(gl, GROUND_VERT, GROUND_FRAG);
    this.work = program(gl, WORK_VERT, WORK_FRAG);
    this.figure = program(gl, BODY_VERT, BODY_FRAG);
    this.limbs = gl.createTexture();
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.limbs);
    gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA32F, 4, BONES);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    if (!this.sky || !this.ground || !this.work || !this.figure) return;
    // Every vertex is worked out from its number; only the mesh has an index.
    gl.bindVertexArray(gl.createVertexArray());
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
    this.side = 0;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.depthFunc(gl.LEQUAL);
    // Keeps works sharp as they turn edge-on.
    const ext = gl.getExtension("EXT_texture_filter_anisotropic");
    if (ext) {
      this.aniso = ext.TEXTURE_MAX_ANISOTROPY_EXT;
      this.maxAniso = Math.min(8, gl.getParameter(ext.MAX_TEXTURE_MAX_ANISOTROPY_EXT) as number);
    }
    this.gl = gl;
  }

  /* -------------------------------------------------------- textures */

  /** Start making the textures of these works; ones already made are kept. */
  load(els: ReadonlyMap<string, HTMLElement>) {
    for (const [key, el] of els) {
      this.els.set(key, el);
      if (this.textures.has(key)) continue;
      const video = el.querySelector("video"), img = el.querySelector("img");
      const settle = () => this.settle(key);
      if (video) this.onVideoStuck(video, settle);
      if (!this.gl) {
        // The tiles themselves are shown: ready when the page has them.
        if (video) {
          if (video.readyState >= 2) settle();
          else {
            video.addEventListener("loadeddata", settle, { once: true });
            video.preload = "auto";
          }
        } else if (img) void this.loaded(img).then(settle);
        else settle();
        continue;
      }
      const t: Texture = { tex: null, since: 0, video, time: -1 };
      this.textures.set(key, t);
      if (video) {
        // A first frame to be going on with; while it plays, draw() keeps it up to date.
        const first = () => this.queue(() => { this.fromVideo(t, video); settle(); });
        if (video.readyState >= 2) first();
        else {
          video.addEventListener("loadeddata", first, { once: true });
          video.preload = "auto";
        }
      } else if (img) {
        void this.picture(img).then(
          (pic) => this.queue(() => { this.upload(t, pic); if (pic instanceof ImageBitmap) pic.close(); settle(); }),
          settle,
        );
      } else settle();
    }
    this.onProgress(this.settled.size, this.els.size);
  }

  private settle(key: string) {
    if (this.dead || this.settled.has(key)) return;
    this.settled.add(key);
    this.onProgress(this.settled.size, this.els.size);
  }

  /**
   * A video that fails, or that the browser will not fetch until it plays (a
   * phone saving data), must not keep the intro waiting for its first frame.
   */
  private onVideoStuck(video: HTMLVideoElement, cb: () => void) {
    if (video.error) { cb(); return; }
    video.addEventListener("error", cb, { once: true });
    const look = () => {
      window.setTimeout(() => {
        if (video.readyState < 2 && video.networkState === HTMLMediaElement.NETWORK_IDLE) cb();
      }, 1000);
    };
    video.addEventListener("suspend", look);
    look();
  }

  private async loaded(img: HTMLImageElement) {
    img.loading = "eager";
    if (img.complete) return;
    await new Promise<void>((ok) => {
      img.addEventListener("load", () => ok(), { once: true });
      img.addEventListener("error", () => ok(), { once: true });
    });
  }

  /** The picture the page already has, decoded off the main thread at the size we need. */
  private async picture(img: HTMLImageElement): Promise<ImageBitmap | HTMLImageElement> {
    await this.loaded(img);
    const resizeHeight = Math.min(texHeight(), img.naturalHeight);
    try {
      const blob = await (await fetch(img.currentSrc || img.src)).blob();
      return await createImageBitmap(blob, {
        resizeHeight,
        resizeWidth: Math.max(1, Math.round((resizeHeight * img.naturalWidth) / img.naturalHeight)),
        resizeQuality: "high",
        premultiplyAlpha: "premultiply",
      });
    } catch {
      await img.decode();
      return img;
    }
  }

  /** One upload a frame, so loading never shows as a stutter. */
  private queue(job: () => void) {
    if (this.dead) return;
    this.uploads.push(job);
    const next = () => {
      this.pump = 0;
      this.uploads.shift()?.();
      if (this.uploads.length) this.pump = requestAnimationFrame(next);
    };
    if (!this.pump) this.pump = requestAnimationFrame(next);
  }

  private upload(t: Texture, src: TexImageSource) {
    const gl = this.gl;
    if (!gl) return;
    const fresh = !t.tex;
    t.tex ??= gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, t.tex);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
    gl.generateMipmap(gl.TEXTURE_2D);
    if (fresh) {
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      if (this.aniso) gl.texParameterf(gl.TEXTURE_2D, this.aniso, this.maxAniso);
      t.since = performance.now();
    }
  }

  private fromVideo(t: Texture, video: HTMLVideoElement) {
    // Mid-seek, or looping round, a video has no frame: keep the last one.
    if (video.readyState < 2 || video.seeking || !video.videoWidth) return;
    this.scratch ??= document.createElement("canvas").getContext("2d", { alpha: false });
    const c = this.scratch;
    if (!c) return;
    const h = Math.min(texHeight(), video.videoHeight);
    const w = Math.max(1, Math.round((h * video.videoWidth) / video.videoHeight));
    if (c.canvas.width !== w || c.canvas.height !== h) { c.canvas.width = w; c.canvas.height = h; }
    c.drawImage(video, 0, 0, w, h);
    t.time = video.currentTime;
    this.upload(t, c.canvas);
  }

  /** Take a work's picture from another video that is showing it: the lightbox's. */
  borrow(key: string, video: HTMLVideoElement) {
    const t = this.textures.get(key);
    if (t && this.gl) this.fromVideo(t, video);
  }

  /** Whether a work has a picture yet. */
  has(key: string) { return !!this.textures.get(key)?.tex; }

  /* --------------------------------------------------------- drawing */

  /** `scale`: device pixels per CSS px, at most the screen's own. */
  resize(w: number, h: number, scale: number, blocky: boolean) {
    const W = Math.max(1, Math.round(w * scale)), H = Math.max(1, Math.round(h * scale));
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
    this.canvas.style.imageRendering = blocky ? "pixelated" : "";
  }

  /** The mesh's triangles, cut along the same diagonal as three.js's PlaneGeometry. */
  private index(gl: WebGL2RenderingContext, cells: number) {
    const side = cells + 1;
    if (this.side === side) return;
    this.side = side;
    const out = new Uint32Array(cells * cells * 6);
    let i = 0;
    for (let z = 0; z < cells; z++) for (let x = 0; x < cells; x++) {
      const a = x + side * z, b = a + side, c = b + 1, d = a + 1;
      out[i++] = a; out[i++] = b; out[i++] = d;
      out[i++] = b; out[i++] = c; out[i++] = d;
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, out, gl.STATIC_DRAW);
  }

  /** Paint the world, the works back to front as given. True while something is still fading in or due. */
  draw(list: readonly Paint[], eye: Eye, set: Settings, scene: Scene): boolean {
    const { gl, sky, ground } = this;
    if (!gl || !sky || !ground) return false;
    const now = performance.now();

    // At most one video frame a frame, taking turns.
    for (let i = 0; i < list.length; i++) {
      const p = list[(this.turn + i) % list.length]!;
      const t = this.textures.get(p.key);
      if (!t?.video || t.video.readyState < 2 || p.alpha < 0.05) continue;
      // One whose first frame could not be had (it was still seeking) gets it here, playing or not.
      if (t.tex && (t.video.paused || t.video.currentTime === t.time)) continue;
      this.fromVideo(t, t.video);
      this.turn = (this.turn + i + 1) % list.length;
      break;
    }

    // World to screen, the camera's place already taken off. Columns, for WebGL.
    const NEAR = 0.05, FAR = 6000, f = 1 / eye.tan, fx = (f * eye.h) / eye.w;
    const ox = (2 * eye.cx) / eye.w - 1, oy = 1 - (2 * eye.cy) / eye.h;
    const dz = (FAR + NEAR) / (FAR - NEAR), wz = (-2 * FAR * NEAR) / (FAR - NEAR);
    const view = new Float32Array(16);
    for (let i = 0 as 0 | 1 | 2; i < 3; i++) {
      const a = eye.ahead[i];
      view[i * 4] = eye.right[i] * fx + a * ox;
      view[i * 4 + 1] = eye.up[i] * f + a * oy;
      view[i * 4 + 2] = a * dz;
      view[i * 4 + 3] = a;
    }
    view[14] = wz;

    const ready: Ready = (p) => {
      gl.useProgram(p.id);
      const { at } = p;
      const one = (k: string, v: number) => { if (at[k]) gl.uniform1f(at[k], v); };
      const three = (k: string, v: Vec) => { if (at[k]) gl.uniform3f(at[k], v[0], v[1], v[2]); };
      if (at.uView) gl.uniformMatrix4fv(at.uView, false, view);
      three("uCam", eye.at);
      one("uHue", (set.hue * Math.PI) / 180);
      one("uNegative", set.negative ? 1 : 0);
      one("uLevels", set.levels);
      one("uDim", scene.dim);
      three("uDimTo", scene.dimTo);
      three("uFogColor", linear(set.fogColor));
      one("uFog", set.fog);
      one("uFogStart", set.fogStart);
      return { at, one, three };
    };

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.depthMask(true);
    gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.disable(gl.DEPTH_TEST);
    ready(sky);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.enable(gl.DEPTH_TEST);

    if (scene.dim < 0.999) {
      const g = ready(ground);
      const cell = set.size / set.segments;
      const cells = Math.min(MAX_CELLS, 2 * Math.ceil(set.horizon / cell));
      this.index(gl, cells);
      // The shader's own square starts at -size / 2: stay on its lines.
      const from = (v: number) => (Math.round((v + set.size / 2) / cell) - cells / 2) * cell - set.size / 2;
      gl.uniform1i(g.at.uSide!, cells + 1);
      g.one("uCell", cell);
      gl.uniform2f(g.at.uCorner!, from(eye.at[0]), from(eye.at[2]));
      gl.uniform2f(g.at.uEye!, eye.at[0], eye.at[2]);
      g.one("uReach", Math.min(set.horizon, ((cells - 2) * cell) / 2));
      g.three("uAhead", eye.ahead);
      g.one("uTime", scene.time);
      g.one("uClock", scene.clock);
      g.three("uPointer", scene.pointer);
      if (g.at.uRipples) gl.uniform4fv(g.at.uRipples, scene.ripples);
      if (g.at.uFlow) gl.uniform2f(g.at.uFlow, set.flowX, set.flowZ);
      const { c, r } = scene.globe;
      gl.uniform4f(g.at.uWell!, c[0], c[2], set.well, r * 1.5);
      gl.uniform4f(g.at.uGlobe!, c[0], c[2], r, set.shadow);
      gl.uniform4f(g.at.uBody!, ...scene.bodyShadow);
      g.three("uColorHigh", linear(set.colorHigh));
      g.three("uColorMid", linear(set.colorMid));
      g.three("uColorLow", linear(set.colorLow));
      g.one("uAmp", set.amp);
      g.one("uRidge", set.ridge); g.one("uRidgeFreq", set.ridgeFreq); g.one("uRidgeAngle", set.ridgeAngle); g.one("uRidgeSpeed", set.ridgeSpeed);
      g.one("uCrate", set.crate); g.one("uCrateFreq", set.crateFreq); g.one("uCrateSpeed", set.crateSpeed);
      g.one("uNoise", set.noise); g.one("uNoiseFreq", set.noiseFreq); g.one("uNoiseSpeed", set.noiseSpeed);
      g.one("uWarp", set.warp); g.one("uWarpFreq", set.warpFreq); g.one("uWarpSpeed", set.warpSpeed);
      g.one("uMidPos", set.midPos); g.one("uMidWidth", Math.max(set.midWidth, 0.001)); g.one("uBands", set.bands); g.one("uBandShift", set.bandShift);
      g.one("uShade", set.shade);
      g.one("uGrain", set.grain); g.one("uGrainSize", set.grainSize); g.one("uGrainSpeed", set.grainSpeed); g.one("uGrainColor", set.grainColor);
      g.one("uHoverLift", set.hoverLift); g.one("uHoverRadius", Math.max(set.hoverRadius, 0.1)); g.one("uHoverSwirl", set.hoverSwirl); g.one("uHoverColor", set.hoverColor);
      g.one("uRippleAmp", set.rippleAmp); g.one("uRippleSpeed", set.rippleSpeed); g.one("uRippleWave", Math.max(set.rippleWave, 0.1)); g.one("uRippleDecay", set.rippleDecay);
      gl.drawElements(gl.TRIANGLES, cells * cells * 6, gl.UNSIGNED_INT, 0);
    }

    // The works see the ground in front of them, but not each other: they are in
    // order. The figure comes between those behind it and those before it, so
    // that its soft edges lie on what is really there.
    const you = scene.body, chest = you?.groups[1]?.[0]?.a;
    const before = (p: Paint) => {
      if (!chest || p.out > 0) return true;
      const [x, y] = [p.x, p.y], n: Vec = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
      const side = (q: Vec) => (q[0] - p.c[0]) * n[0] + (q[1] - p.c[1]) * n[1] + (q[2] - p.c[2]) * n[2];
      return side(chest) * side(eye.at) < 0;
    };
    const behind = you ? this.works(list.filter((p) => !before(p)), ready, scene, now) : false;
    if (you) this.you(you, eye, ready, set, scene);
    return this.works(you ? list.filter(before) : list, ready, scene, now) || behind;
  }

  /** The figure. */
  private you({ groups, seat, split, head, scale }: Figure, eye: Eye, ready: Ready, set: Settings, { time, clock }: Scene) {
    const gl = this.gl!;
    gl.enable(gl.DEPTH_TEST);
    gl.depthMask(true);
    const b = ready(this.figure!), rows = this.rows;
    const balls = new Float32Array(GROUPS * 4), spans = new Float32Array(GROUPS * 2);
    // How far the waves on the skin, and whatever sticks out of the head, reach past the rest.
    const wave = 0.016 * set.liquidSize * set.liquid;
    const room = wave + 0.02 + set.head * Math.max(1, set.headLong) * (0.13 + 0.035 * Math.max(0, Math.max(set.nose, set.cheeks, set.chin, set.jaw, set.eyes) - 1));
    const seen = (v: Vec): Vec => [(v[0] - eye.at[0]) / scale, (v[1] - eye.at[1]) / scale, (v[2] - eye.at[2]) / scale];
    const low: Vec = [Infinity, Infinity, Infinity], top: Vec = [-Infinity, -Infinity, -Infinity];
    let i = 0;
    groups.forEach((bones, g) => {
      const from = i, middle: Vec = [0, 0, 0];
      for (const o of bones) {
        if (i >= LIMBS) break;
        const a = seen(o.a), c = seen(o.b), at = i++ * 16;
        const fat = (Math.max(o.ra, o.rb) * 1.15 + o.belly + o.melt * 0.5) / scale + wave;
        for (const x of [0, 1, 2] as const) {
          low[x] = Math.min(low[x], a[x] - fat, c[x] - fat);
          top[x] = Math.max(top[x], a[x] + fat, c[x] + fat);
          middle[x] += (a[x] + c[x]) / 2;
        }
        // The flat way, square to the limb.
        const l: Vec = [c[0] - a[0], c[1] - a[1], c[2] - a[2]];
        const k = (o.side[0] * l[0] + o.side[1] * l[1] + o.side[2] * l[2]) / (l[0] ** 2 + l[1] ** 2 + l[2] ** 2 || 1);
        const s: Vec = [o.side[0] - l[0] * k, o.side[1] - l[1] * k, o.side[2] - l[2] * k], n = Math.hypot(...s) || 1;
        rows.set([...a, o.ra / scale, ...c, o.rb / scale, s[0] / n, s[1] / n, s[2] / n, o.flat, o.belly / scale, o.melt / scale, 0, 0], at);
      }
      // A ball round them all.
      const count = Math.max(1, i - from);
      let far = 0;
      for (const x of [0, 1, 2] as const) middle[x] /= count;
      for (let j = from; j < i; j++) {
        const q = j * 16, more = Math.max(rows[q + 3]!, rows[q + 7]!) * 1.15 + rows[q + 12]! + rows[q + 13]!;
        for (const e of [q, q + 4]) far = Math.max(far, more + Math.hypot(rows[e]! - middle[0], rows[e + 1]! - middle[1], rows[e + 2]! - middle[2]));
      }
      balls.set([...middle, far + wave + 0.03], g * 4);
      spans.set([from, i], g * 2);
    });
    const halves = seat.flatMap((o) => {
      const at = seen(o.at), r0 = o.r / scale;
      for (const x of [0, 1, 2] as const) { low[x] = Math.min(low[x], at[x] - r0 - wave - 0.02); top[x] = Math.max(top[x], at[x] + r0 + wave + 0.02); }
      return [...at, r0];
    });
    const skull = seen(head.at);
    for (const x of [0, 1, 2] as const) { low[x] = Math.min(low[x], skull[x] - room); top[x] = Math.max(top[x], skull[x] + room); }
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, this.limbs);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 4, BONES, gl.RGBA, gl.FLOAT, rows);
    gl.activeTexture(gl.TEXTURE0);
    gl.uniform1i(b.at.uLimbs!, 1);
    gl.uniform4fv(b.at.uGroup!, balls);
    gl.uniform2fv(b.at.uSpan!, spans);
    gl.uniform4fv(b.at.uSeat!, halves);
    b.one("uSplit", split / scale);
    gl.uniform2f(b.at.uCute!, set.cheeks, set.smile);
    b.three("uInk", linear(set.eyeInk));
    b.three("uHead", skull); b.three("uR", head.r); b.three("uU", head.u); b.three("uF", head.f);
    b.three("uColorHigh", linear(set.colorHigh)); b.three("uColorMid", linear(set.colorMid)); b.three("uColorLow", linear(set.colorLow));
    gl.uniform4f(b.at.uWaves!, set.crateFreq, set.crateSpeed, set.warp, time);
    b.three("uBand", [set.midPos, Math.max(set.midWidth, 0.001), set.horizon]);
    gl.uniform4f(b.at.uHeadForm!, set.head, set.headLong, set.nose, set.jaw);
    gl.uniform4f(b.at.uFace!, set.brow, set.eyes, set.lips, set.chin);
    gl.uniform4f(b.at.uMetal!, set.shine, set.contrast, set.lamps, set.tinge);
    gl.uniform4f(b.at.uExtra!, set.outline, set.rainbow, set.glow, room);
    b.three("uLiquid", [wave, 18 / set.liquidSize, clock * 1.6 * set.liquidSpeed]);
    b.three("uSkin", linear(set.skin));
    b.three("uLow", low); b.three("uHigh", top);
    b.one("uScale", scale);
    b.one("uPixel", (2 * eye.tan) / this.canvas.height);
    // The far sides of the box, so it is still there with the camera inside.
    gl.enable(gl.CULL_FACE);
    gl.cullFace(gl.FRONT);
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 14);
    gl.disable(gl.CULL_FACE);
  }

  /** These works, back to front. Whether any is still on its way. */
  private works(list: readonly Paint[], ready: Ready, scene: Scene, now: number): boolean {
    const gl = this.gl!, w = ready(this.work!);
    gl.depthMask(false);
    w.three("ink", scene.ink);
    let waiting = false;
    for (const p of list) {
      const t = this.textures.get(p.key);
      if (!t?.tex) { waiting = true; continue; }
      const arrived = Math.min(1, (now - t.since) / ARRIVE);
      if (arrived < 1) waiting = true;
      const alpha = p.alpha * arrived;
      if (alpha < 0.004) continue;
      if (p.out > 0) gl.disable(gl.DEPTH_TEST); else gl.enable(gl.DEPTH_TEST);
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      w.three("C", p.c);
      w.three("X", p.x);
      w.three("Y", p.y);
      gl.uniform2f(w.at.size!, p.w, p.h);
      w.one("alpha", alpha);
      w.one("soft", p.soft);
      w.one("ring", p.ring ? 1 : 0);
      w.one("dot_", p.dot ? 1 : 0);
      w.one("uPlain", p.out);
      w.one("uDim", 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    return waiting;
  }
}
