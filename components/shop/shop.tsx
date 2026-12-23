"use client";

import { useEffect, useState } from "react";
import Scramble from "@/components/scramble";
import type { Artwork } from "@/lib/artwork";
import "./shop.css";

/**
 * The shop, kept in its own module so the gallery's layout can change around
 * it: the gallery only asks `useSold()` once, `isForSale()` for the filter,
 * and renders <SoldDot> on a tile and <BuyBlock> in the work's detail.
 */

const euros = new Intl.NumberFormat("es-ES", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

/** Payment Links Stripe has closed after their sale, from /api/sold. Empty until it answers, or if it cannot. */
export function useSold(): ReadonlySet<string> {
  const [sold, setSold] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    let live = true;
    fetch("/api/sold")
      .then((r) => (r.ok ? r.json() : { sold: [] }))
      .then((b: { sold?: string[] }) => { if (live) setSold(new Set(b.sold ?? [])); })
      .catch(() => undefined);
    return () => { live = false; };
  }, []);
  return sold;
}

export const isSold = (a: Artwork, sold: ReadonlySet<string>) =>
  !!a.sale && (a.sale.sold || (!!a.sale.buy && sold.has(a.sale.buy)));

/** What the "For sale" filter lets through: priced and not yet sold. */
export const isForSale = (a: Artwork, sold: ReadonlySet<string>) => !!a.sale && !isSold(a, sold);

/** The gallery convention: a small red dot on a sold work. */
export function SoldDot({ art, sold }: { art: Artwork; sold: ReadonlySet<string> }) {
  return isSold(art, sold) ? <span className="shop-dot" aria-hidden="true" /> : null;
}

/** Price and Buy, or Sold, under a work's caption. Nothing for works not for sale. */
export function BuyBlock({ art, sold }: { art: Artwork; sold: ReadonlySet<string> }) {
  const sale = art.sale;
  if (!sale) return null;
  if (isSold(art, sold)) {
    return (
      <div className="shop">
        <span className="shop-dot shop-dot-inline" aria-hidden="true" /> <Scramble text="Sold" />
      </div>
    );
  }
  return (
    <div className="shop">
      <span className="shop-price"><Scramble text={euros.format(sale.price)} /></span>
      <span className="shop-note"><Scramble text="Original · shipping within Spain" /></span>
      {sale.buy ? (
        // Same tab: Stripe's checkout returns here when it is done or cancelled.
        <a className="shop-buy" href={sale.buy}><Scramble text="Buy" /></a>
      ) : (
        <a className="shop-buy" href={`mailto:llonchfrank@gmail.com?subject=${encodeURIComponent(art.title)}`}><Scramble text="Ask" /></a>
      )}
    </div>
  );
}
