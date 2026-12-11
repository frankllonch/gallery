/**
 * Which Payment Links have sold out, so a work shows "Sold" on its own the
 * moment Stripe closes its link — no edit, no redeploy.
 *
 * Every original's link is created in Stripe with "Limit the number of
 * payments: 1": after the sale Stripe deactivates it. This asks Stripe for the
 * account's links and returns the URLs of the inactive ones. Setting
 * `"sold": true` in artwork.json still works and is the permanent record.
 *
 * Needs STRIPE_SECRET_KEY in Vercel's environment variables: a *restricted*
 * key with only "Payment Links: Read". Without it this answers an empty list
 * and the site relies on the JSON alone.
 */

export const dynamic = "force-dynamic";

interface PaymentLink { url: string; active: boolean; id: string }

export async function GET() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return Response.json({ sold: [] });

  const sold: string[] = [];
  try {
    let after = "";
    // 100 links a page; an artist's shop will rarely need a second one.
    for (let page = 0; page < 10; page++) {
      const res = await fetch(
        `https://api.stripe.com/v1/payment_links?limit=100${after ? `&starting_after=${after}` : ""}`,
        { headers: { Authorization: `Bearer ${key}` }, cache: "no-store" },
      );
      if (!res.ok) throw new Error(`Stripe answered ${res.status}`);
      const body = (await res.json()) as { data: PaymentLink[]; has_more: boolean };
      for (const link of body.data) if (!link.active) sold.push(link.url);
      if (!body.has_more || !body.data.length) break;
      after = body.data[body.data.length - 1]!.id;
    }
  } catch (err) {
    console.warn(`[shop] could not read payment links: ${(err as Error).message}`);
    return Response.json({ sold: [] }, { headers: { "Cache-Control": "public, s-maxage=30" } });
  }

  // Vercel's edge keeps the answer a minute, so Stripe is asked at most once a minute however many people visit.
  return Response.json({ sold }, { headers: { "Cache-Control": "public, s-maxage=60, stale-while-revalidate=300" } });
}
