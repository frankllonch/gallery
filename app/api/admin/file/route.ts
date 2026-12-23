import { randomBytes } from "node:crypto";
import { denied } from "@/lib/admin/auth";
import { createBlob } from "@/lib/admin/github";

export const dynamic = "force-dynamic";

/**
 * One file per request, the raw bytes as the body. The phone has already
 * shrunk it; Vercel refuses request bodies over 4.5 MB, so that is the cap.
 * The file is stored in the repo but belongs to no commit until the artwork
 * that lists it is published.
 */
const MAX_FILE_BYTES = 4.4 * 1024 * 1024;

const EXT: Record<string, string> = {
  "image/jpeg": ".jpg",
  "image/png": ".png",
  "image/webp": ".webp",
  "video/mp4": ".mp4",
};

const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "work";

export async function POST(req: Request) {
  const no = await denied();
  if (no) return no;

  const type = (req.headers.get("content-type") ?? "").split(";")[0]!.trim();
  const ext = EXT[type];
  if (!ext) return Response.json({ error: `Can't take ${type || "that file type"}` }, { status: 415 });

  const bytes = new Uint8Array(await req.arrayBuffer());
  if (!bytes.length) return Response.json({ error: "Empty file" }, { status: 400 });
  if (bytes.length > MAX_FILE_BYTES) return Response.json({ error: "File is over 4.4 MB" }, { status: 413 });

  const hint = new URL(req.url).searchParams.get("title") ?? "";
  // Random tail: two works with the same title never share a filename, and a
  // filename never changes meaning (the image cache keeps them for a year).
  const name = `${slugify(hint)}-${randomBytes(3).toString("hex")}${ext}`;
  try {
    const sha = await createBlob(bytes);
    return Response.json({ name, sha });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}
