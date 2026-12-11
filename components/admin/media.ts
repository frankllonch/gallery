/**
 * Everything the phone does to a file before it leaves: photos are turned,
 * cropped and shrunk on a canvas; videos are re-encoded to H.264 MP4 with
 * WebCodecs (through mediabunny). Both have to end up under the 4.4 MB a
 * single upload request may carry on Vercel.
 */

import type { PercentCrop } from "react-image-crop";

export const MAX_UPLOAD = 4.4 * 1024 * 1024;
/** The lightbox never shows more than this; matches scripts/build-artwork.mjs. */
const MAX_EDGE = 2400;

export type Turn = 0 | 90 | 180 | 270;

/** Draws `src` turned clockwise by `turn`, cropped to `crop` (percent of the turned picture), at most `maxEdge` px. */
async function draw(src: Blob, turn: Turn, crop: PercentCrop | undefined, maxEdge: number): Promise<HTMLCanvasElement> {
  // createImageBitmap applies the EXIF orientation a phone photo carries.
  const bmp = await createImageBitmap(src);
  try {
    const sideways = turn === 90 || turn === 270;
    const rw = sideways ? bmp.height : bmp.width;
    const rh = sideways ? bmp.width : bmp.height;
    const c = crop && crop.width > 0 && crop.height > 0 ? crop : { x: 0, y: 0, width: 100, height: 100 };
    const cx = (c.x / 100) * rw;
    const cy = (c.y / 100) * rh;
    const cw = (c.width / 100) * rw;
    const ch = (c.height / 100) * rh;
    const s = Math.min(1, maxEdge / Math.max(cw, ch));

    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(cw * s));
    canvas.height = Math.max(1, Math.round(ch * s));
    const ctx = canvas.getContext("2d")!;
    ctx.imageSmoothingQuality = "high";
    ctx.scale(s, s);
    ctx.translate(-cx, -cy);
    if (turn === 90) {
      ctx.translate(rw, 0);
      ctx.rotate(Math.PI / 2);
    } else if (turn === 180) {
      ctx.translate(rw, rh);
      ctx.rotate(Math.PI);
    } else if (turn === 270) {
      ctx.translate(0, rh);
      ctx.rotate(-Math.PI / 2);
    }
    ctx.drawImage(bmp, 0, 0);
    return canvas;
  } finally {
    bmp.close();
  }
}

const toBlob = (c: HTMLCanvasElement, type: string, q: number) =>
  new Promise<Blob | null>((r) => c.toBlob(r, type, q));

/** A small turned copy, for the crop screen (uncropped) and the thumbnails. */
export async function preview(src: Blob, turn: Turn, crop?: PercentCrop, edge = 1200): Promise<string> {
  const c = await draw(src, turn, crop, edge);
  const b = await toBlob(c, "image/jpeg", 0.85);
  return URL.createObjectURL(b!);
}

/** The finished photo: WebP where the browser can write it, else JPEG. */
export async function renderPhoto(src: Blob, turn: Turn, crop?: PercentCrop): Promise<Blob> {
  const canvas = await draw(src, turn, crop, MAX_EDGE);
  for (const q of [0.86, 0.78, 0.68, 0.55]) {
    let b = await toBlob(canvas, "image/webp", q);
    if (!b || b.type !== "image/webp") {
      // Safari can't encode WebP and quietly hands back a PNG. JPEG has no
      // transparency, so lay the picture on white first.
      const flat = document.createElement("canvas");
      flat.width = canvas.width;
      flat.height = canvas.height;
      const ctx = flat.getContext("2d")!;
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, flat.width, flat.height);
      ctx.drawImage(canvas, 0, 0);
      b = await toBlob(flat, "image/jpeg", q + 0.04);
    }
    if (b && b.size <= MAX_UPLOAD) return b;
  }
  throw new Error("Couldn't get this photo under 4.4 MB");
}

/**
 * Re-encodes a video to H.264/AAC MP4 small enough to upload. The bitrate is
 * worked out from the length so the result lands just under the cap; a short
 * loop keeps full HD, a long one drops to 720p or below.
 */
export async function compressVideo(file: File, onProgress: (p: number) => void): Promise<Blob> {
  const mb = await import("mediabunny");
  const budget = 4.0 * 1024 * 1024 * 8; // bits, leaving room for the container

  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  const duration = await input.computeDuration();
  const track = await input.getPrimaryVideoTrack();
  if (!track || !duration) throw new Error("Couldn't read this video");

  // Already small and already H.264? Upload as it is.
  if (file.size <= MAX_UPLOAD && file.type === "video/mp4" && track.codec === "avc") {
    onProgress(1);
    return file;
  }

  let factor = 1;
  for (let attempt = 0; attempt < 3; attempt++) {
    const total = (budget / duration) * 0.94 * factor;
    const audio = total > 900_000 ? 96_000 : total > 400_000 ? 64_000 : 0;
    const video = Math.min(5_000_000, total - audio);
    if (video < 250_000) {
      throw new Error(`This video is ${Math.round(duration)} s long, too long to fit in 4 MB. Trim it under about 2 minutes.`);
    }
    const edge = video > 2_500_000 ? 1920 : video > 1_200_000 ? 1280 : video > 600_000 ? 960 : 720;
    const w = track.displayWidth;
    const h = track.displayHeight;
    const scale = Math.min(1, edge / Math.max(w, h));
    const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

    const output = new mb.Output({
      format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }),
      target: new mb.BufferTarget(),
    });
    const conversion = await mb.Conversion.init({
      input,
      output,
      tracks: "primary",
      video: {
        codec: "avc",
        width: even(w * scale),
        height: even(h * scale),
        fit: "contain",
        bitrate: Math.round(video),
        forceTranscode: true,
        // Bake any rotation into the pixels; the site reads width and height from the file.
        allowTransformationMetadata: false,
      },
      audio: audio ? { codec: "aac", bitrate: audio } : { discard: true },
      showWarnings: false,
    });
    if (!conversion.isValid) {
      throw new Error("This browser can't re-encode that video. Try Safari or Chrome, or export it as MP4 first.");
    }
    conversion.onProgress = (p) => onProgress(p);
    await conversion.execute();
    const buf = output.target.buffer;
    if (!buf) throw new Error("Video encoding produced nothing");
    if (buf.byteLength <= MAX_UPLOAD) return new Blob([buf], { type: "video/mp4" });
    factor *= 0.75; // encoders overshoot; go again a notch lower
  }
  throw new Error("Couldn't get this video under 4.4 MB");
}
