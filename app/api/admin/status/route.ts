import { denied } from "@/lib/admin/auth";
import { deployState } from "@/lib/admin/github";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const no = await denied();
  if (no) return no;
  const sha = new URL(req.url).searchParams.get("sha") ?? "";
  if (!/^[0-9a-f]{40}$/.test(sha)) return Response.json({ error: "Bad sha" }, { status: 400 });
  try {
    return Response.json(await deployState(sha));
  } catch {
    // The token may lack Deployments: read. The page then just says "about a minute".
    return Response.json({ state: "unknown" });
  }
}
