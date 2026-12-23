import { COOKIE, isAdmin, newSession, passwordMatches } from "@/lib/admin/auth";

export const dynamic = "force-dynamic";

export async function GET() {
  return Response.json({ loggedIn: await isAdmin() });
}

export async function POST(req: Request) {
  const { password } = (await req.json().catch(() => ({}))) as { password?: unknown };
  if (typeof password !== "string" || !passwordMatches(password)) {
    // A pause on every miss makes guessing slow without any state to keep.
    await new Promise((r) => setTimeout(r, 800));
    return Response.json({ error: "Wrong password" }, { status: 401 });
  }
  const s = newSession();
  const res = Response.json({ loggedIn: true });
  res.headers.append(
    "Set-Cookie",
    `${COOKIE}=${s.value}; Path=/; Max-Age=${s.maxAge}; HttpOnly; Secure; SameSite=Strict`,
  );
  return res;
}

export async function DELETE() {
  const res = Response.json({ loggedIn: false });
  res.headers.append("Set-Cookie", `${COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Strict`);
  return res;
}
