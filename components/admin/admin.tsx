"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import type { PercentCrop } from "react-image-crop";
import PhotoAdjust from "./photo-adjust";
import { compressVideo, preview, renderPhoto, type Turn } from "./media";
import "./admin.css";

/**
 * The phone's way into the gallery: log in once, then add, edit, hide,
 * reorder or delete works. Every save is a commit to the repo, and the site is
 * live with it once Vercel has deployed (about a minute).
 */

interface Entry {
  files: string[];
  title?: string;
  description?: string;
  size?: string;
  year?: number;
  type?: string;
  medium?: string;
  price?: number;
  buy?: string;
  sold?: boolean;
  hidden?: boolean;
}

interface Item {
  id: string;
  kind: "image" | "video";
  /** Already in the repo under this name. */
  name?: string;
  /** New bytes to upload (a new file, or an existing photo being re-cut). */
  source?: Blob;
  turn: Turn;
  crop?: PercentCrop;
  thumb: string;
}

interface Draft {
  key?: string; // first filename of the entry being edited; absent for a new work
  title: string;
  description: string;
  size: string;
  year: string;
  type: string;
  medium: string;
  price: string;
  buy: string;
  sold: boolean;
  hidden: boolean;
  items: Item[];
}

const MAX_FILES = 8;
const VIDEO = /\.(mp4|m4v|mov|webm)$/i;
const fileUrl = (name: string) => `/artwork/${encodeURIComponent(name)}`;
let uid = 0;
const nextId = () => `i${++uid}`;

/** Thumbnails of files uploaded in this session, before the deploy serves them. */
const localThumbs = new Map<string, string>();
const thumbFor = (name: string) => localThumbs.get(name) ?? fileUrl(name);

async function api<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(path, { ...init, credentials: "same-origin" });
  const body = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) throw Object.assign(new Error(body.error || `Request failed (${res.status})`), { status: res.status });
  return body;
}

function emptyDraft(): Draft {
  return {
    title: "", description: "", size: "", year: String(new Date().getFullYear()), type: "", medium: "digital",
    price: "", buy: "", sold: false, hidden: false, items: [],
  };
}

function draftOf(e: Entry): Draft {
  return {
    key: e.files[0],
    title: e.title ?? "",
    description: e.description ?? "",
    size: e.size ?? "",
    year: e.year ? String(e.year) : "",
    type: e.type ?? "",
    medium: e.medium === "analog" ? "analog" : "digital",
    price: e.price ? String(e.price) : "",
    buy: e.buy ?? "",
    sold: e.sold === true,
    hidden: e.hidden === true,
    items: e.files.map((name) => ({
      id: nextId(), kind: VIDEO.test(name) ? "video" : "image", name, turn: 0, thumb: thumbFor(name),
    })),
  };
}

/* ------------------------------------------------------------------ root */

export default function Admin() {
  const [auth, setAuth] = useState<"checking" | "out" | "in">("checking");
  const [list, setList] = useState<Entry[] | null>(null);
  const [error, setError] = useState<string>();
  const [draft, setDraft] = useState<Draft | null>(null);
  const [live, setLive] = useState<{ sha: string; what: string; state: string; url?: string } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await api<{ artworks: Entry[] }>("/api/admin/artworks");
      setList(r.artworks);
      setError(undefined);
    } catch (e) {
      if ((e as { status?: number }).status === 401) setAuth("out");
      else setError((e as Error).message);
    }
  }, []);

  useEffect(() => {
    api<{ loggedIn: boolean }>("/api/admin/login")
      .then((r) => setAuth(r.loggedIn ? "in" : "out"))
      .catch(() => setAuth("out"));
  }, []);

  useEffect(() => {
    if (auth === "in") load();
  }, [auth, load]);

  // Follow the deploy of the last save until it is live.
  useEffect(() => {
    if (!live || live.state === "live" || live.state === "failed" || live.state === "unknown") return;
    let n = 0;
    const t = setInterval(async () => {
      n++;
      const r = await api<{ state: string; url?: string }>(`/api/admin/status?sha=${live.sha}`).catch(() => null);
      if (r && r.state !== "building") setLive((l) => (l && l.sha === live.sha ? { ...l, state: r.state, url: r.url } : l));
      else if (n > 60) setLive((l) => (l ? { ...l, state: "unknown" } : l)); // 5 minutes
    }, 5000);
    return () => clearInterval(t);
  }, [live]);

  // The page scrolls inside .adm; start each view (list, editor) at the top.
  const editing = draft !== null;
  useEffect(() => {
    document.querySelector(".adm")?.scrollTo(0, 0);
  }, [editing]);

  const saved = (r: { commit: string; artworks: Entry[] }, what: string) => {
    setList(r.artworks);
    setLive({ sha: r.commit, what, state: "building" });
  };

  /** Small changes straight from the list. */
  const quick = async (body: object, what: string) => {
    try {
      saved(await api("/api/admin/artworks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }), what);
    } catch (e) {
      setError((e as Error).message);
      load();
    }
  };

  if (auth === "checking") return <Shell><p className="adm-muted">…</p></Shell>;
  if (auth === "out") return <Shell><Login onIn={() => setAuth("in")} /></Shell>;

  return (
    <Shell
      right={
        !draft && (
          <button type="button" onClick={async () => { await api("/api/admin/login", { method: "DELETE" }); setAuth("out"); }}>
            Log out
          </button>
        )
      }
    >
      {live && <LiveBanner {...live} onClose={() => setLive(null)} />}
      {error && <p className="adm-error" onClick={() => setError(undefined)}>{error}</p>}

      {draft ? (
        <Editor
          initial={draft}
          onCancel={() => setDraft(null)}
          onSaved={(r, what) => { saved(r, what); setDraft(null); }}
        />
      ) : (
        <>
          <button type="button" className="adm-big" onClick={() => setDraft(emptyDraft())}>
            + New artwork
          </button>
          {!list ? (
            <p className="adm-muted">Loading the gallery…</p>
          ) : (
            <ol className="adm-list">
              {list.map((e, i) => (
                <li key={e.files[0] + i} className={e.hidden ? "adm-hidden" : ""}>
                  <button type="button" className="adm-list-main" onClick={() => setDraft(draftOf(e))}>
                    <Thumb name={e.files[0]!} />
                    <span>
                      <strong>{e.title || "Untitled"}</strong>
                      <small>
                        {[e.year, e.hidden && "hidden", e.sold ? "sold" : e.price ? `€${e.price}` : null].filter(Boolean).join(" · ")}
                      </small>
                    </span>
                  </button>
                  <span className="adm-list-tools">
                    <button type="button" aria-label="Move up" disabled={i === 0} onClick={() => quick({ op: "move", key: e.files[0], to: i - 1 }, `Moved "${e.title}"`)}>↑</button>
                    <button type="button" aria-label="Move down" disabled={i === list.length - 1} onClick={() => quick({ op: "move", key: e.files[0], to: i + 1 }, `Moved "${e.title}"`)}>↓</button>
                    <button type="button" onClick={() => quick({ op: "hide", key: e.files[0], hidden: !e.hidden }, `${e.hidden ? "Showing" : "Hid"} "${e.title}"`)}>
                      {e.hidden ? "Show" : "Hide"}
                    </button>
                  </span>
                </li>
              ))}
            </ol>
          )}
        </>
      )}
    </Shell>
  );
}

function Shell({ children, right }: { children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <div className="adm">
      <header className="adm-head">
        <Link href="/">Gallery</Link>
        <span>Upload</span>
        <span className="adm-head-right">{right}</span>
      </header>
      <main className="adm-main">{children}</main>
    </div>
  );
}

function Thumb({ name, src }: { name: string; src?: string }) {
  const url = src ?? thumbFor(name);
  const [broken, setBroken] = useState(false);
  if (broken) return <span className="adm-thumb adm-thumb-empty">soon</span>;
  return VIDEO.test(name) && !url.startsWith("blob:") ? (
    <video className="adm-thumb" src={url + "#t=0.1"} muted playsInline preload="metadata" onError={() => setBroken(true)} />
  ) : (
    // eslint-disable-next-line @next/next/no-img-element
    <img className="adm-thumb" src={url} alt="" loading="lazy" onError={() => setBroken(true)} />
  );
}

function LiveBanner({ what, state, url, onClose }: { what: string; state: string; url?: string; onClose: () => void }) {
  const text =
    state === "live" ? "Live on the site." :
    state === "failed" ? "The site build failed. The change is saved; check Vercel." :
    state === "unknown" ? "Saved. If it isn't on the site in a few minutes, check the build in Vercel." :
    "Saved. Putting it live (about a minute)…";
  return (
    <div className={`adm-banner adm-banner-${state}`}>
      <span><strong>{what}.</strong> {text} {state === "live" && <a href={url || "/"}>View</a>}</span>
      <button type="button" aria-label="Close" onClick={onClose}>×</button>
    </div>
  );
}

/* ----------------------------------------------------------------- login */

function Login({ onIn }: { onIn: () => void }) {
  const [pw, setPw] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string>();
  return (
    <form
      className="adm-login"
      onSubmit={async (ev) => {
        ev.preventDefault();
        setBusy(true);
        setErr(undefined);
        try {
          await api("/api/admin/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password: pw }) });
          onIn();
        } catch (e) {
          setErr((e as Error).message);
        } finally {
          setBusy(false);
        }
      }}
    >
      <label>
        Password
        <input type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} autoFocus />
      </label>
      {err && <p className="adm-error">{err}</p>}
      <button type="submit" className="adm-big" disabled={busy || !pw}>{busy ? "…" : "Log in"}</button>
    </form>
  );
}

/* ---------------------------------------------------------------- editor */

function Editor({
  initial,
  onCancel,
  onSaved,
}: {
  initial: Draft;
  onCancel: () => void;
  onSaved: (r: { commit: string; artworks: Entry[] }, what: string) => void;
}) {
  const [d, setD] = useState<Draft>(initial);
  const [adjusting, setAdjusting] = useState<string>();
  const [busy, setBusy] = useState<string>();
  const [err, setErr] = useState<string>();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const picker = useRef<HTMLInputElement>(null);
  const isNew = !d.key;

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD((x) => ({ ...x, [k]: v }));
  const setItems = (f: (items: Item[]) => Item[]) => setD((x) => ({ ...x, items: f(x.items) }));

  const addFiles = async (files: FileList | null) => {
    if (!files) return;
    const room = MAX_FILES - d.items.length;
    const picked = Array.from(files).slice(0, room);
    const made: Item[] = [];
    for (const f of picked) {
      const video = f.type.startsWith("video/") || VIDEO.test(f.name);
      made.push({
        id: nextId(),
        kind: video ? "video" : "image",
        source: f,
        turn: 0,
        thumb: video ? "" : await preview(f, 0, undefined, 400).catch(() => ""),
      });
    }
    setItems((items) => [...items, ...made]);
    if (files.length > room) setErr(`Only ${MAX_FILES} files per artwork; the rest were left out.`);
  };

  const move = (i: number, by: number) =>
    setItems((items) => {
      const out = [...items];
      const [x] = out.splice(i, 1);
      out.splice(Math.max(0, Math.min(out.length, i + by)), 0, x!);
      return out;
    });

  /** Re-cut a photo that is already on the site: fetch it and treat it as new. */
  const adjust = async (it: Item) => {
    if (!it.source && it.name) {
      setBusy("Loading photo…");
      try {
        const res = await fetch(thumbFor(it.name));
        if (!res.ok) throw new Error("That photo isn't live yet. Try again in a minute.");
        const blob = await res.blob();
        setItems((items) => items.map((x) => (x.id === it.id ? { ...x, source: blob } : x)));
      } catch (e) {
        setErr((e as Error).message);
        return;
      } finally {
        setBusy(undefined);
      }
    }
    setAdjusting(it.id);
  };

  const post = (body: object) =>
    api<{ commit: string; artworks: Entry[] }>("/api/admin/artworks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });

  const publish = async () => {
    setErr(undefined);
    if (!d.title.trim()) return setErr("Give it a title.");
    if (!d.items.length) return setErr("Add at least one photo.");
    try {
      const add: { name: string; sha: string }[] = [];
      const names: string[] = [];
      for (const [n, it] of d.items.entries()) {
        // Untouched files already in the repo go through as they are.
        if (!it.source || (it.name && !it.crop && it.turn === 0)) {
          names.push(it.name!);
          continue;
        }
        const label = `${n + 1} of ${d.items.length}`;
        let blob: Blob;
        if (it.kind === "video") {
          setBusy(`Compressing video ${label}…`);
          blob = await compressVideo(it.source as File, (p) => setBusy(`Compressing video ${label}… ${Math.round(p * 100)}%`));
        } else {
          setBusy(`Preparing photo ${label}…`);
          blob = await renderPhoto(it.source, it.turn, it.crop);
        }
        setBusy(`Uploading ${label} (${(blob.size / 1048576).toFixed(1)} MB)…`);
        const up = await api<{ name: string; sha: string }>(`/api/admin/file?title=${encodeURIComponent(d.title)}`, {
          method: "POST",
          headers: { "Content-Type": blob.type },
          body: blob,
        });
        localThumbs.set(up.name, URL.createObjectURL(blob));
        add.push(up);
        names.push(up.name);
      }
      setBusy("Publishing…");
      const fields = {
        title: d.title, description: d.description, size: d.size, year: d.year, type: d.type, medium: d.medium,
        price: d.price, buy: d.buy, sold: d.sold, hidden: d.hidden,
      };
      const r = await post(isNew ? { op: "create", fields, files: names, add } : { op: "update", key: d.key, fields, files: names, add });
      onSaved(r, isNew ? `Added "${d.title.trim()}"` : `Saved "${d.title.trim()}"`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  const remove = async () => {
    if (!confirmDelete) return setConfirmDelete(true);
    setBusy("Deleting…");
    try {
      onSaved(await post({ op: "delete", key: d.key }), `Deleted "${d.title}"`);
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(undefined);
    }
  };

  useEffect(() => {
    if (adjusting) document.querySelector(".adm")?.scrollTo(0, 0);
  }, [adjusting]);

  const adjustingItem = d.items.find((x) => x.id === adjusting);
  if (adjustingItem?.source) {
    return (
      <PhotoAdjust
        source={adjustingItem.source}
        turn={adjustingItem.turn}
        crop={adjustingItem.crop}
        onCancel={() => setAdjusting(undefined)}
        onDone={async (turn, crop) => {
          const thumb = await preview(adjustingItem.source!, turn, crop, 400).catch(() => adjustingItem.thumb);
          setItems((items) => items.map((x) => (x.id === adjusting ? { ...x, turn, crop, thumb } : x)));
          setAdjusting(undefined);
        }}
      />
    );
  }

  return (
    <form className="adm-form" onSubmit={(e) => { e.preventDefault(); publish(); }}>
      <div className="adm-row">
        <button type="button" onClick={onCancel} disabled={!!busy}>← Back</button>
        <strong>{isNew ? "New artwork" : "Edit"}</strong>
      </div>

      <section>
        <div className="adm-files">
          {d.items.map((it, i) => (
            <figure key={it.id}>
              {it.kind === "video" && it.source ? (
                <span className="adm-thumb adm-thumb-empty">video</span>
              ) : (
                <Thumb name={it.name ?? "photo.jpg"} src={it.thumb || undefined} />
              )}
              {i === 0 && <figcaption>cover</figcaption>}
              <div className="adm-file-tools">
                <button type="button" aria-label="Earlier" disabled={i === 0} onClick={() => move(i, -1)}>←</button>
                {it.kind === "image" && <button type="button" onClick={() => adjust(it)}>Crop</button>}
                <button type="button" aria-label="Later" disabled={i === d.items.length - 1} onClick={() => move(i, 1)}>→</button>
                <button type="button" aria-label="Remove" onClick={() => setItems((items) => items.filter((x) => x.id !== it.id))}>×</button>
              </div>
            </figure>
          ))}
          {d.items.length < MAX_FILES && (
            <button type="button" className="adm-add" onClick={() => picker.current?.click()}>
              + Photo
              <br />
              or video
            </button>
          )}
        </div>
        <input
          ref={picker}
          type="file"
          accept="image/*,video/*"
          multiple
          hidden
          onChange={(e) => { addFiles(e.target.files); e.target.value = ""; }}
        />
        <p className="adm-muted">The first one is what shows in the gallery.</p>
      </section>

      <label>Title *<input value={d.title} onChange={(e) => set("title", e.target.value)} required maxLength={120} /></label>
      <label>Description<textarea value={d.description} onChange={(e) => set("description", e.target.value)} rows={3} maxLength={2000} /></label>
      <div className="adm-two">
        <label>Size<input value={d.size} onChange={(e) => set("size", e.target.value)} placeholder="60 × 80 cm" maxLength={60} /></label>
        <label>Year<input value={d.year} onChange={(e) => set("year", e.target.value)} inputMode="numeric" maxLength={4} /></label>
      </div>
      <div className="adm-two">
        <label>
          Type
          <select value={d.type} onChange={(e) => set("type", e.target.value)}>
            <option value="">Automatic (video = animation)</option>
            <option value="painting">Painting</option>
            <option value="animation">Animation</option>
          </select>
        </label>
        <label>
          Digital / analog
          <select value={d.medium} onChange={(e) => set("medium", e.target.value)}>
            <option value="digital">Digital</option>
            <option value="analog">Analog</option>
          </select>
        </label>
      </div>

      <fieldset>
        <legend>Shop</legend>
        <div className="adm-two">
          <label>Price €<input value={d.price} onChange={(e) => set("price", e.target.value)} inputMode="decimal" placeholder="not for sale" /></label>
          <label className="adm-check"><input type="checkbox" checked={d.sold} onChange={(e) => set("sold", e.target.checked)} /> Sold</label>
        </div>
        <label>Stripe buy link<input value={d.buy} onChange={(e) => set("buy", e.target.value)} inputMode="url" placeholder="https://buy.stripe.com/…" /></label>
      </fieldset>

      <label className="adm-check"><input type="checkbox" checked={d.hidden} onChange={(e) => set("hidden", e.target.checked)} /> Hidden (saved, but not on the site)</label>

      {err && <p className="adm-error">{err}</p>}
      {busy && <p className="adm-busy">{busy}</p>}

      <button type="submit" className="adm-big" disabled={!!busy}>{isNew ? (d.hidden ? "Save hidden" : "Publish") : "Save"}</button>
      {!isNew && (
        <button type="button" className={`adm-delete${confirmDelete ? " adm-armed" : ""}`} disabled={!!busy} onClick={remove}>
          {confirmDelete ? "Tap again to delete for good" : "Delete artwork"}
        </button>
      )}
    </form>
  );
}
