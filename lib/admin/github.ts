/**
 * The upload page writes to the gallery the same way a person would: a commit
 * to the repo that adds files under public/artwork/ and changes
 * content/artwork.json. Vercel deploys that commit like any other push, so
 * git stays the only copy of the gallery and nothing else needs hosting.
 *
 * Uses GitHub's git-data API (blobs, trees, commits, refs) so one publish is
 * one commit, however many files it carries.
 *
 * Environment:
 *   GITHUB_TOKEN   fine-grained token for this repo: Contents read/write,
 *                  Deployments read (for the "live" check).
 *   GITHUB_REPO    owner/name. Defaults to the repo Vercel deployed from.
 *   GITHUB_BRANCH  Defaults to the branch Vercel deployed from, so a preview
 *                  deploy writes to its own branch and never to main.
 */

const API = process.env.GITHUB_API_URL || "https://api.github.com";
export const JSON_PATH = "content/artwork.json";
export const ART_DIR = "public/artwork";

export function repo(): string {
  if (process.env.GITHUB_REPO) return process.env.GITHUB_REPO;
  const o = process.env.VERCEL_GIT_REPO_OWNER;
  const s = process.env.VERCEL_GIT_REPO_SLUG;
  return o && s ? `${o}/${s}` : "frankllonch/gallery";
}

export const branch = () => process.env.GITHUB_BRANCH || process.env.VERCEL_GIT_COMMIT_REF || "main";

export class GitHubError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export async function gh<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<T> {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new GitHubError(500, "GITHUB_TOKEN is not set in the environment");
  const res = await fetch(`${API}/repos/${repo()}${path}`, {
    method: init.method ?? "GET",
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.body ? { "Content-Type": "application/json" } : {}),
    },
    body: init.body ? JSON.stringify(init.body) : undefined,
    cache: "no-store",
  });
  if (!res.ok) {
    const text = await res.text().catch(() => "");
    throw new GitHubError(res.status, `GitHub ${init.method ?? "GET"} ${path}: ${res.status} ${text.slice(0, 300)}`);
  }
  return (await res.json()) as T;
}

/** Stores the bytes in the repo's object database; returns the blob sha. Not part of any commit yet. */
export async function createBlob(bytes: Uint8Array): Promise<string> {
  const { sha } = await gh<{ sha: string }>("/git/blobs", {
    method: "POST",
    body: { content: Buffer.from(bytes).toString("base64"), encoding: "base64" },
  });
  return sha;
}

/* ---------------------------------------------------------------- data */

export interface Entry {
  files: string[];
  title?: string;
  description?: string;
  size?: string;
  year?: number;
  type?: string;
  price?: number;
  buy?: string;
  sold?: boolean;
  hidden?: boolean;
  [other: string]: unknown;
}

export interface ArtworkFile {
  _how_to?: unknown;
  artworks: Entry[];
  [other: string]: unknown;
}

interface Head {
  commit: string;
  tree: string;
}

async function head(): Promise<Head> {
  const ref = await gh<{ object: { sha: string } }>(`/git/ref/heads/${encodeURIComponent(branch())}`);
  const commit = await gh<{ tree: { sha: string } }>(`/git/commits/${ref.object.sha}`);
  return { commit: ref.object.sha, tree: commit.tree.sha };
}

async function readJsonAt(commit: string): Promise<ArtworkFile> {
  const file = await gh<{ content: string; encoding: string }>(
    `/contents/${JSON_PATH}?ref=${commit}`,
  );
  const data = JSON.parse(Buffer.from(file.content, "base64").toString("utf8")) as ArtworkFile;
  if (!Array.isArray(data.artworks)) data.artworks = [];
  // Older entries may name a single `file`; the editor always works with `files`.
  for (const e of data.artworks) {
    if (!Array.isArray(e.files)) e.files = typeof e.file === "string" ? [e.file] : [];
    delete e.file;
  }
  return data;
}

export async function readArtworks(): Promise<{ data: ArtworkFile; commit: string }> {
  const h = await head();
  return { data: await readJsonAt(h.commit), commit: h.commit };
}

export interface Change {
  message: string;
  /** New files: name inside public/artwork and the blob sha from createBlob. */
  add?: { name: string; sha: string }[];
  /** Names inside public/artwork to remove. */
  remove?: string[];
}

/**
 * Reads artwork.json at the branch head, lets `edit` change it, and commits the
 * result with any files added or removed. If someone else pushed in between
 * (a laptop, another phone) it starts again from the new head, so nothing is
 * overwritten.
 */
export async function commit(edit: (data: ArtworkFile) => Change): Promise<{ sha: string; data: ArtworkFile }> {
  for (let attempt = 0; ; attempt++) {
    const h = await head();
    const data = await readJsonAt(h.commit);
    const change = edit(data);

    // Never delete a file another entry still shows.
    const inUse = new Set(data.artworks.flatMap((e) => e.files));
    const remove = (change.remove ?? []).filter((n) => !inUse.has(n));

    const json = JSON.stringify(data, null, 2) + "\n";
    const tree = await gh<{ sha: string }>("/git/trees", {
      method: "POST",
      body: {
        base_tree: h.tree,
        tree: [
          { path: JSON_PATH, mode: "100644", type: "blob", content: json },
          ...(change.add ?? []).map((f) => ({ path: `${ART_DIR}/${f.name}`, mode: "100644", type: "blob", sha: f.sha })),
          ...remove.map((n) => ({ path: `${ART_DIR}/${n}`, mode: "100644", type: "blob", sha: null })),
        ],
      },
    });
    const made = await gh<{ sha: string }>("/git/commits", {
      method: "POST",
      body: { message: change.message, tree: tree.sha, parents: [h.commit] },
    });
    try {
      await gh(`/git/refs/heads/${encodeURIComponent(branch())}`, {
        method: "PATCH",
        body: { sha: made.sha, force: false },
      });
      return { sha: made.sha, data };
    } catch (err) {
      // 422 "Update is not a fast forward": the branch moved under us. Redo on top of it.
      if (err instanceof GitHubError && err.status === 422 && attempt < 3) continue;
      throw err;
    }
  }
}

/* -------------------------------------------------------------- status */

export type LiveState = "building" | "live" | "failed" | "unknown";

/** Whether Vercel has finished deploying a commit, from the deployment it reports back to GitHub. */
export async function deployState(sha: string): Promise<{ state: LiveState; url?: string }> {
  const deployments = await gh<{ id: number; environment: string }[]>(`/deployments?sha=${sha}&per_page=10`);
  if (!deployments.length) return { state: "building" };
  // Production first when there is one.
  const d = deployments.find((x) => /production/i.test(x.environment)) ?? deployments[0]!;
  const statuses = await gh<{ state: string; environment_url?: string; target_url?: string }[]>(
    `/deployments/${d.id}/statuses?per_page=1`,
  );
  const s = statuses[0];
  if (!s) return { state: "building" };
  if (s.state === "success") return { state: "live", url: s.environment_url || s.target_url };
  if (s.state === "failure" || s.state === "error") return { state: "failed", url: s.target_url };
  return { state: "building" };
}
