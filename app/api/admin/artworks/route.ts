import { denied } from "@/lib/admin/auth";
import { commit, readArtworks, type Entry } from "@/lib/admin/github";

export const dynamic = "force-dynamic";

/** Every entry, hidden ones included, straight from the branch head. */
export async function GET() {
  const no = await denied();
  if (no) return no;
  try {
    const { data, commit: sha } = await readArtworks();
    return Response.json({ artworks: data.artworks, commit: sha });
  } catch (err) {
    return Response.json({ error: (err as Error).message }, { status: 502 });
  }
}

/* ------------------------------------------------------------------ write */

/** What the phone may set. Anything else already on an entry is left as it is. */
interface Fields {
  title?: unknown;
  description?: unknown;
  size?: unknown;
  year?: unknown;
  type?: unknown;
  medium?: unknown;
  price?: unknown;
  buy?: unknown;
  sold?: unknown;
  hidden?: unknown;
}

type Op =
  | { op: "create"; fields: Fields; files: string[]; add: Upload[] }
  | { op: "update"; key: string; fields: Fields; files: string[]; add: Upload[] }
  | { op: "delete"; key: string }
  | { op: "move"; key: string; to: number }
  | { op: "hide"; key: string; hidden: boolean };

interface Upload {
  name: string;
  sha: string;
}

class Bad extends Error {}

const NAME = /^[a-z0-9-]+\.(jpg|png|webp|mp4)$/;
const SHA = /^[0-9a-f]{40}$/;

const text = (v: unknown, max: number) => (typeof v === "string" ? v.trim().slice(0, max) : "");

/** Writes the editable fields onto an entry: set when given, removed when blank. */
function apply(entry: Entry, f: Fields) {
  const set = (k: keyof Fields, v: unknown) => {
    if (v === undefined || v === "" || v === false || v === null) delete entry[k];
    else (entry as Record<string, unknown>)[k] = v;
  };
  const title = text(f.title, 120);
  if (!title) throw new Bad("A title is required");
  entry.title = title;
  set("description", text(f.description, 2000));
  set("size", text(f.size, 60));

  const year = Number.parseInt(String(f.year ?? ""), 10);
  set("year", Number.isFinite(year) && year > 0 && year < 3000 ? year : undefined);

  const type = text(f.type, 20);
  set("type", type === "painting" || type === "animation" ? type : undefined);

  // Never blank: a page loaded before this field existed leaves it as it was.
  const medium = text(f.medium, 20);
  if (medium === "digital" || medium === "analog") set("medium", medium);

  const price = Number.parseFloat(String(f.price ?? "").replace(",", "."));
  set("price", Number.isFinite(price) && price > 0 ? Math.round(price * 100) / 100 : undefined);

  const buy = text(f.buy, 300);
  if (buy && !/^https:\/\/buy\.stripe\.com\/[\w-]+$/.test(buy)) throw new Bad("The buy link must be a Stripe Payment Link (https://buy.stripe.com/…)");
  set("buy", buy);

  set("sold", f.sold === true);
  set("hidden", f.hidden === true);
}

function find(list: Entry[], key: string): number {
  const i = list.findIndex((e) => e.files[0] === key);
  if (i < 0) throw new Bad("That artwork isn't there any more. Reload and try again.");
  return i;
}

function checkUploads(add: Upload[]): Upload[] {
  if (!Array.isArray(add)) return [];
  for (const u of add) if (!NAME.test(u?.name ?? "") || !SHA.test(u?.sha ?? "")) throw new Bad("Bad upload");
  return add;
}

/** The final file list: each one either already on the entry or uploaded just now. */
function checkFiles(files: unknown, allowed: Set<string>): string[] {
  if (!Array.isArray(files) || !files.length) throw new Bad("Add at least one photo");
  if (files.length > 8) throw new Bad("At most 8 files per artwork");
  const out = files.map(String);
  for (const f of out) if (!allowed.has(f)) throw new Bad(`Unknown file ${f}`);
  if (new Set(out).size !== out.length) throw new Bad("A file is listed twice");
  return out;
}

export async function POST(req: Request) {
  const no = await denied();
  if (no) return no;
  const body = (await req.json().catch(() => null)) as Op | null;
  if (!body || typeof body !== "object") return Response.json({ error: "Bad request" }, { status: 400 });

  try {
    const result = await commit((data) => {
      const list = data.artworks;
      switch (body.op) {
        case "create": {
          const add = checkUploads(body.add);
          const files = checkFiles(body.files, new Set(add.map((u) => u.name)));
          const entry: Entry = { files };
          apply(entry, body.fields);
          list.unshift(entry); // new work goes on top
          return { message: `Add "${entry.title}" from the upload page`, add };
        }
        case "update": {
          const i = find(list, body.key);
          const entry = list[i]!;
          const add = checkUploads(body.add);
          const before = entry.files;
          const files = checkFiles(body.files, new Set([...before, ...add.map((u) => u.name)]));
          apply(entry, body.fields);
          entry.files = files;
          return {
            message: `Edit "${entry.title}" from the upload page`,
            add: add.filter((u) => files.includes(u.name)),
            remove: before.filter((f) => !files.includes(f)),
          };
        }
        case "delete": {
          const i = find(list, body.key);
          const [gone] = list.splice(i, 1);
          return { message: `Delete "${gone!.title ?? gone!.files[0]}" from the upload page`, remove: gone!.files };
        }
        case "move": {
          const i = find(list, body.key);
          const to = Math.max(0, Math.min(list.length - 1, Math.trunc(Number(body.to))));
          const [e] = list.splice(i, 1);
          list.splice(to, 0, e!);
          return { message: `Move "${e!.title}" to position ${to + 1}` };
        }
        case "hide": {
          const e = list[find(list, body.key)]!;
          if (body.hidden) e.hidden = true;
          else delete e.hidden;
          return { message: `${body.hidden ? "Hide" : "Show"} "${e.title}"` };
        }
        default:
          throw new Bad("Unknown operation");
      }
    });
    return Response.json({ commit: result.sha, artworks: result.data.artworks });
  } catch (err) {
    const status = err instanceof Bad ? 400 : 502;
    return Response.json({ error: (err as Error).message }, { status });
  }
}
