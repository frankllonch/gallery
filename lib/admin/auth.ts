import { createHmac, timingSafeEqual } from "node:crypto";
import { cookies } from "next/headers";

/**
 * The upload page's login: one password, in UPLOAD_PASSWORD on Vercel.
 *
 * A correct password sets an HttpOnly cookie that holds an expiry and an HMAC
 * of it, keyed by the password itself. Nothing is stored server-side, and
 * changing UPLOAD_PASSWORD logs every phone out.
 */

export const COOKIE = "gal_admin";
export const MAX_AGE = 60 * 60 * 24 * 90; // 90 days

function key(): string {
  const pw = process.env.UPLOAD_PASSWORD;
  if (!pw || pw.length < 8) throw new Error("UPLOAD_PASSWORD is not set (8+ characters) in the environment");
  return "gallery-admin:" + pw;
}

const sign = (exp: number) => createHmac("sha256", key()).update(String(exp)).digest("base64url");

function same(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function passwordMatches(given: string): boolean {
  const pw = process.env.UPLOAD_PASSWORD ?? "";
  // Compare digests so the length of the real password does not leak.
  const h = (s: string) => createHmac("sha256", "pw").update(s).digest("base64url");
  return pw.length >= 8 && same(h(given), h(pw));
}

export function newSession(): { value: string; maxAge: number } {
  const exp = Math.floor(Date.now() / 1000) + MAX_AGE;
  return { value: `${exp}.${sign(exp)}`, maxAge: MAX_AGE };
}

export async function isAdmin(): Promise<boolean> {
  const raw = (await cookies()).get(COOKIE)?.value;
  if (!raw) return false;
  const [expStr, mac] = raw.split(".");
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || !mac || exp < Date.now() / 1000) return false;
  try {
    return same(mac, sign(exp));
  } catch {
    return false;
  }
}

/** For route handlers: a 401 response when the caller is not logged in, else null. */
export async function denied(): Promise<Response | null> {
  return (await isAdmin()) ? null : Response.json({ error: "Not logged in" }, { status: 401 });
}
