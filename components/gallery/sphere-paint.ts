/**
 * Draws the sphere's works on one WebGL canvas.
 *
 * As page elements each work was a layer of its own for the browser to blend,
 * thirty of them turning in perspective under the menu's `difference`, three
 * of them 4K videos: that is what dropped frames, and video layers flash as
 * they are promoted and demoted. Here a work is a small texture and the whole
 * globe is one picture.
 *
 * Textures are made ahead of time, one per frame, decoded off the main thread
 * and cut to the size the globe needs, so choosing Sphere has nothing to load.
 * sphere.ts decides where everything goes; this only paints it.
 */

export type Vec = [number, number, number];

/** One work to paint: its two edges per CSS px and its top left corner, px from the globe's centre. */
export interface Paint {
  key: string;
  x: Vec;
  y: Vec;
  o: Vec;
  w: number;
  h: number;
  alpha: number;
  /** 0 to 1: softened under the pointer. */
  soft: number;
  /** Outlined, for the keyboard. */
  ring: boolean;
  /** Has the shop's red dot. */
  dot: boolean;
}

/** Texture height, px: enough for a work zoomed right in; less on a phone, where they are smaller. */
const texHeight = () => (Math.min(window.innerWidth, window.innerHeight) < 600 ? 512 : 768);
/** ms: a work whose texture arrives late fades in instead of popping. */
const ARRIVE = 250;

const VERT = `#version 300 es
in vec2 at;
uniform vec3 X, Y, O;
uniform vec2 size, centre, screen;
uniform float dist;
out vec2 uv;
void main() {
  vec3 p = O + X * at.x * size.x + Y * at.y * size.y;
  float w = 1.0 - p.z / dist;
  vec2 q = (p.xy + centre * w) / screen * 2.0 - w;
  uv = at;
  gl_Position = vec4(q.x, -q.y, 0.0, w);
}`;

const FRAG = `#version 300 es
precision highp float;
in vec2 uv;
uniform sampler2D tex;
uniform vec2 size;
uniform vec3 ink;
uniform float alpha, soft, ring, dot_;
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
  color = c * alpha;
}`;

interface Texture {
  tex: WebGLTexture | null;
  /** When it first had a picture; 0 until then. */
  since: number;
  video: HTMLVideoElement | null;
  /** The video time last painted. */
  time: number;
}

export class SpherePainter {
  readonly canvas: HTMLCanvasElement;
  private gl: WebGL2RenderingContext | null = null;
  private at: Record<string, WebGLUniformLocation | null> = {};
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
    this.canvas.className = "gal-sphere-canvas";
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
    const gl = this.canvas.getContext("webgl2", { alpha: true, antialias: true, depth: false, premultipliedAlpha: true, powerPreference: "high-performance" });
    if (!gl) return;
    const make = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      return s;
    };
    const prog = gl.createProgram()!;
    gl.attachShader(prog, make(gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, make(gl.FRAGMENT_SHADER, FRAG));
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) {
      console.warn(`[sphere] falling back to page elements: ${gl.getProgramInfoLog(prog) ?? ""}`);
      return;
    }
    gl.useProgram(prog);
    for (const n of ["X", "Y", "O", "size", "centre", "screen", "dist", "ink", "alpha", "soft", "ring", "dot_"]) {
      this.at[n] = gl.getUniformLocation(prog, n);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
    const a = gl.getAttribLocation(prog, "at");
    gl.enableVertexAttribArray(a);
    gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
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

  resize(w: number, h: number) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const W = Math.round(w * dpr), H = Math.round(h * dpr);
    if (this.canvas.width !== W || this.canvas.height !== H) { this.canvas.width = W; this.canvas.height = H; }
  }

  /** Paint these, back to front. True while something is still fading in or due. */
  draw(list: readonly Paint[], view: { cx: number; cy: number; w: number; h: number }, dist: number, ink: Vec): boolean {
    const gl = this.gl;
    if (!gl) return false;
    const now = performance.now();

    // At most one video frame a frame, taking turns.
    for (let i = 0; i < list.length; i++) {
      const p = list[(this.turn + i) % list.length]!;
      const t = this.textures.get(p.key);
      if (!t?.video || !t.tex || t.video.paused || t.video.currentTime === t.time || p.alpha < 0.05) continue;
      this.fromVideo(t, t.video);
      this.turn = (this.turn + i + 1) % list.length;
      break;
    }

    gl.viewport(0, 0, this.canvas.width, this.canvas.height);
    gl.clearColor(0, 0, 0, 0);
    gl.clear(gl.COLOR_BUFFER_BIT);
    gl.uniform2f(this.at.centre!, view.cx, view.cy);
    gl.uniform2f(this.at.screen!, view.w, view.h);
    gl.uniform1f(this.at.dist!, dist);
    gl.uniform3f(this.at.ink!, ...ink);
    let waiting = false;
    for (const p of list) {
      const t = this.textures.get(p.key);
      if (!t?.tex) { waiting = true; continue; }
      const arrived = Math.min(1, (now - t.since) / ARRIVE);
      if (arrived < 1) waiting = true;
      const alpha = p.alpha * arrived;
      if (alpha < 0.004) continue;
      gl.bindTexture(gl.TEXTURE_2D, t.tex);
      gl.uniform3f(this.at.X!, ...p.x);
      gl.uniform3f(this.at.Y!, ...p.y);
      gl.uniform3f(this.at.O!, ...p.o);
      gl.uniform2f(this.at.size!, p.w, p.h);
      gl.uniform1f(this.at.alpha!, alpha);
      gl.uniform1f(this.at.soft!, p.soft);
      gl.uniform1f(this.at.ring!, p.ring ? 1 : 0);
      gl.uniform1f(this.at.dot_!, p.dot ? 1 : 0);
      gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    }
    return waiting;
  }
}
