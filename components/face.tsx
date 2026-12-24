"use client";

import { useEffect, useRef } from "react";
import { onIntroDone } from "@/lib/intro";

/**
 * The cursor: my head, a real 3D model drawn with the forty lines of WebGL
 * below and no library. It rides on the pointer in place of the arrow and
 * looks the way it is going: it turns left, right, up or down with the
 * movement, and comes back to face you when the pointer rests. A click drops its jaw, cut
 * square like a puppet's, for as long as the button is held. Once it is
 * still nothing is drawn until the pointer moves again.
 *
 * Ported from the personal page (its components/face.tsx), where the model is
 * built by scripts/build-head.py: a stack of rings
 * as wide as a front photo's outline and as deep as the side profile in a video
 * of the head turning, with the face's relief from face landmarks on the front.
 * Its skin is the photo where the surface faces front and four video frames on
 * the sides, repainted flat like a game texture. public/head/head.bin holds the
 * mesh, public/head/skin.webp the texture (four panels: front, back, left, right).
 *
 * Nothing is fetched before the intro loader has left, and nothing at all on a
 * touch screen or under prefers-reduced-motion: there the arrow stays an arrow.
 */
const VERT = `
attribute vec3 aPos; attribute vec3 aNor; attribute vec2 aUv;
uniform mat3 uRot; uniform float uAspect; uniform mediump float uOpen; // mediump: the fragment shader reads it too
varying vec3 vN; varying vec2 vUv; varying float vY; varying float vJaw;
void main() {
  // The jaw, cut like a puppet's: a block from the line of the lips down to the chin, as wide as the mouth.
  vJaw = step(aPos.y, -0.265) * step(-0.9, aPos.y) * step(abs(aPos.x), 0.2) * step(0.42, aPos.z);
  vec3 q = aPos - vec3(0.0, uOpen * 0.15 * vJaw, 0.05);
  vec3 p = uRot * q;
  vN = uRot * aNor; vUv = aUv; vY = p.y;
  float w = 7.0 - p.z;                               // the camera, seven face-widths away: a long lens, kind to noses
  gl_Position = vec4(p.x * 5.3 / uAspect, (p.y - 0.1) * 5.3, -p.z * 0.2 * w, w);
}`;

const FRAG = `
precision mediump float;
uniform sampler2D uTex; uniform float uFloor; uniform float uOpen;
varying vec3 vN; varying vec2 vUv; varying float vY; varying float vJaw;
void main() {
  vec3 n = normalize(vN);
  float d = max(dot(n, normalize(vec3(0.35, 0.45, 0.82))), 0.0);   // key light, up and to the right
  float rim = pow(1.0 - max(n.z, 0.0), 3.0) * 0.22;
  float fill = max(-n.y, 0.0) * 0.4;                               // light from below, so the ledge under the jaw is not a black line
  vec3 c = texture2D(uTex, vUv).rgb * (0.55 + 0.6 * d + fill) + vec3(0.9, 0.95, 1.0) * rim;
  // The skin stretched between the jaw and the rest is the inside of the mouth: paint it dark.
  float gap = step(0.03, vJaw) * step(vJaw, 0.97) * step(0.02, uOpen);
  c = mix(c, vec3(0.09, 0.01, 0.02), gap);
  float a = smoothstep(uFloor, uFloor + 0.34, vY);                 // the bust fades out at the bottom
  gl_FragColor = vec4(c * a, a);
}`;

const MAX_YAW = 1.15; // radians; the sides are real, the back of the head is a guess and stays out of sight
const MAX_PITCH = 0.45;
const FULL = 22; // pixels a frame that count as a full turn

export default function Face() {
  const box = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const el = box.current;
    const cv = canvas.current;
    if (!el || !cv) return;
    const gl = cv.getContext("webgl", { alpha: true, antialias: true, premultipliedAlpha: true });
    if (!gl) return;

    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const hover = window.matchMedia("(hover: hover) and (pointer: fine)").matches;
    if (still || !hover) return;
    const root = document.documentElement;
    let cancelled = false;
    let ready = false;
    let shown = false;
    let raf = 0;
    let count = 0;
    let x = 0, y = 0; // where the pointer is
    let lastX = 0, lastY = 0; // where it was a frame ago
    let vx = 0, vy = 0; // its speed, smoothed
    let yaw = 0;
    let pitch = 0;
    let uRot: WebGLUniformLocation | null = null;
    let uAspect: WebGLUniformLocation | null = null;
    let uOpen: WebGLUniformLocation | null = null;
    let open = 0; // how far the jaw has dropped, 0 … 1
    let pressed = false;

    const size = () => {
      const k = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(el.clientWidth * k);
      const h = Math.round(el.clientHeight * k);
      if (cv.width !== w || cv.height !== h) {
        cv.width = w;
        cv.height = h;
      }
    };

    const draw = () => {
      size();
      gl.viewport(0, 0, cv.width, cv.height);
      gl.uniform1f(uAspect, cv.width / cv.height);
      gl.uniform1f(uOpen, open);
      const cy = Math.cos(yaw), sy = Math.sin(yaw), cx = Math.cos(pitch), sx = Math.sin(pitch);
      gl.uniformMatrix3fv(uRot, false, [cy, sx * sy, -cx * sy, 0, cx, sx, sy, -sx * cy, cx * cy]); // Rx(pitch) · Ry(yaw)
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.drawElements(gl.TRIANGLES, count, gl.UNSIGNED_SHORT, 0);
    };

    // The pointer sits on the nose.
    const place = () => {
      el.style.transform = `translate3d(${x - el.offsetWidth / 2}px, ${y - el.offsetHeight * 0.47}px, 0)`;
    };

    const tick = () => {
      raf = 0;
      if (!ready || !shown) return;
      vx += (x - lastX - vx) * 0.25;
      vy += (y - lastY - vy) * 0.25;
      lastX = x;
      lastY = y;
      const toYaw = Math.max(-1, Math.min(1, vx / FULL)) * MAX_YAW;
      const toPitch = Math.max(-1, Math.min(1, vy / FULL)) * MAX_PITCH;
      // Quick to turn, slow to come back, so a short flick still reads as a look.
      yaw += (toYaw - yaw) * (Math.abs(toYaw) > Math.abs(yaw) ? 0.3 : 0.06);
      pitch += (toPitch - pitch) * (Math.abs(toPitch) > Math.abs(pitch) ? 0.3 : 0.06);
      open += ((pressed ? 1 : 0) - open) * 0.4;
      if (!pressed && open < 0.01) open = 0;
      draw();
      // At rest and facing front there is nothing left to draw: stop until the pointer moves again.
      if (!pressed && open === 0 && Math.abs(vx) + Math.abs(vy) < 0.02 && Math.abs(yaw) + Math.abs(pitch) < 0.002) {
        yaw = pitch = vx = vy = 0;
        draw();
        return;
      }
      raf = requestAnimationFrame(tick);
    };

    const show = (on: boolean) => {
      if (on === shown) return;
      shown = on;
      root.classList.toggle("head-cursor", on);
      if (on) {
        el.dataset.live = "";
        lastX = x;
        lastY = y;
        if (!raf) raf = requestAnimationFrame(tick);
      } else delete el.dataset.live;
    };

    const onMove = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      // Nothing of the page shows over a full-screen video, so there the arrow comes back.
      if (document.fullscreenElement) { show(false); return; }
      x = e.clientX;
      y = e.clientY;
      place();
      if (ready) {
        show(true);
        if (!raf) raf = requestAnimationFrame(tick);
      }
    };
    // A click opens the mouth for as long as the button is down.
    const onPress = (e: PointerEvent) => {
      if (e.pointerType === "touch") return;
      pressed = e.type === "pointerdown";
      if (ready && shown && !raf) raf = requestAnimationFrame(tick);
    };
    // Leaving the window.
    const onOut = (e: PointerEvent) => {
      if (!e.relatedTarget) show(false);
    };
    const load = async () => {
      const [buf, img] = await Promise.all([
        fetch("/head/head.bin").then((r) => r.arrayBuffer()),
        new Promise<HTMLImageElement>((ok, no) => {
          const i = new Image();
          i.onload = () => ok(i);
          i.onerror = no;
          i.src = "/head/skin.webp";
        }),
      ]);
      if (cancelled) return;

      // head.bin: vertex count, index count, scale; then int16 xyz, uint16 uv, int8 normal (+1 pad), uint16 indices.
      const dv = new DataView(buf);
      const nv = dv.getUint32(0, true);
      count = dv.getUint32(4, true);
      const scale = dv.getFloat32(8, true);
      const p16 = new Int16Array(buf, 12, nv * 3);
      const uv16 = new Uint16Array(buf, 12 + nv * 6, nv * 2);
      const n8 = new Int8Array(buf, 12 + nv * 10, nv * 4);
      const idx = new Uint16Array(buf, 12 + nv * 14, count);
      const pos = new Float32Array(nv * 3);
      const uv = new Float32Array(nv * 2);
      const nor = new Float32Array(nv * 3);
      let floor = Infinity;
      for (let i = 0; i < nv; i++) {
        for (let k = 0; k < 3; k++) {
          pos[i * 3 + k] = (p16[i * 3 + k] / 32767) * scale;
          nor[i * 3 + k] = n8[i * 4 + k] / 127;
        }
        uv[i * 2] = uv16[i * 2] / 65535;
        uv[i * 2 + 1] = uv16[i * 2 + 1] / 65535;
        floor = Math.min(floor, pos[i * 3 + 1]);
      }

      const shader = (type: number, src: string) => {
        const s = gl.createShader(type)!;
        gl.shaderSource(s, src);
        gl.compileShader(s);
        return s;
      };
      const prog = gl.createProgram()!;
      gl.attachShader(prog, shader(gl.VERTEX_SHADER, VERT));
      gl.attachShader(prog, shader(gl.FRAGMENT_SHADER, FRAG));
      gl.linkProgram(prog);
      if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) return;
      gl.useProgram(prog);
      const attr = (name: string, data: Float32Array, n: number) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
        gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
        const at = gl.getAttribLocation(prog, name);
        gl.enableVertexAttribArray(at);
        gl.vertexAttribPointer(at, n, gl.FLOAT, false, 0, 0);
      };
      attr("aPos", pos, 3);
      attr("aNor", nor, 3);
      attr("aUv", uv, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, idx, gl.STATIC_DRAW);
      gl.bindTexture(gl.TEXTURE_2D, gl.createTexture());
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.enable(gl.DEPTH_TEST);
      gl.enable(gl.CULL_FACE);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
      gl.uniform1f(gl.getUniformLocation(prog, "uFloor"), floor);
      uRot = gl.getUniformLocation(prog, "uRot");
      uAspect = gl.getUniformLocation(prog, "uAspect");
      uOpen = gl.getUniformLocation(prog, "uOpen");

      ready = true;
      draw();
    };

    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerdown", onPress, { passive: true });
    window.addEventListener("pointerup", onPress, { passive: true });
    window.addEventListener("pointercancel", onPress, { passive: true });
    document.addEventListener("pointerout", onOut);

    const stopWaiting = onIntroDone(() => {
      load().catch(() => {}); // no model, no head: the arrow stays
    });

    return () => {
      cancelled = true;
      stopWaiting();
      cancelAnimationFrame(raf);
      root.classList.remove("head-cursor");
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerdown", onPress);
      window.removeEventListener("pointerup", onPress);
      window.removeEventListener("pointercancel", onPress);
      document.removeEventListener("pointerout", onOut);
    };
  }, []);

  return (
    <div ref={box} className="face" aria-hidden="true">
      <canvas ref={canvas} />
    </div>
  );
}
