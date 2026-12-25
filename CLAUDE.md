# CLAUDE.md

The gallery site (Next.js 16 App Router, React 19, Tailwind 4). The projects site is a separate repo, `frankllonch/personal_page`; the menu links to it (`LINKS.personal` in components/gallery/menu.tsx) and to GitHub, nothing else.

- `content/artwork.json` + `public/artwork/` — the only things to touch to add work.
- `lib/artwork.ts` — server-only loader: measures images (sharp) and MP4/MOV (tkhd), prefers `<file>.opt.webp` twins written by `scripts/build-artwork.mjs` (prebuild; twins are gitignored).
- `components/gallery/gallery.tsx` — the page: three views of the same tiles (Sphere, Float and Grid), of which the menu offers only Sphere (`VIEWS` in menu.tsx brings the others back), the filters, the pointer label and the lightbox; `gal-` class selectors on purpose. Tiles are never unmounted by a filter (`is-out`), and the grid orders them with CSS `order`, so switching views can fly each tile from one place to the other.
- `components/gallery/float.ts` — the floating canvas: hand-written physics (drift, box collisions with a gap, throw with momentum, camera pan by dragging the background or scrolling). All tunables in `FLOAT` at the top. Writes transforms to the DOM directly, no React renders per frame.
- `components/gallery/sphere.ts` — the globe: works in rings of latitude (`layoutWorks` finds the smallest radius that holds them, the camera then frames it to a constant size) that always reach the same latitude, `edge`, and leave both poles open, or one ring of them when there are `ringMax` or fewer; filters and sort move the works to their new places (`place(…, "here")`), turn / throw / zoom, and the flight to the lightbox and back (`open`, `handOver`, `close`; gallery.tsx's `flying` hides the plate meanwhile). Tunables in `SPHERE` at the top.
- `components/gallery/sphere-paint.ts` — paints the globe on one WebGL2 canvas, from textures prepared shortly after page load (`warm`); the tiles stay in the page, invisible, for keyboard and screen readers. Hit testing is sphere.ts's `at`. Without WebGL, sphere.ts moves the tiles themselves (one full matrix3d each, no `preserve-3d`).
- `components/gallery/menu.tsx` — the fixed menu: view, kind / medium (digital, analog) / year / for-sale filters, sort (Float and Grid only), grid size, the tshirt, links.
- `components/theme-toggle.tsx` — black tshirt (default) / white tshirt, ported from personal_page: `data-theme="light"` on <html>, kept in localStorage `tshirt`; the inks are `--ink`/`--sheet` in app/globals.css.
- `components/scramble.tsx` — the hover scramble from personal_page, on all the visible text: put new text in `<Scramble text="…" />`. Reach and speed in `SCRAMBLE` at the top.
- `components/loader.tsx` — the intro: a guy who draws until every work has its picture (`reportWorks` / `onWorksLoaded` in `lib/intro.ts`, fed by sphere-paint.ts; at least two rounds, gives up after 20 s without a new one), then throws his pen at the screen. The loop is SVG + CSS in the HTML, so it moves before any script arrives. The drawings are `components/loader-frames.ts`, traced from PNGs by `scripts/build-loader.mjs`. Rendered by app/page.tsx, not the layout, so other routes don't get it.
- `components/face.tsx` + `public/head/` — the cursor: frank's head in 3D (own WebGL, no library), from personal_page, which has the script that builds it. Rendered by app/page.tsx, so /upload keeps the arrow; none on touch screens or under reduced motion. It waits for the intro (`lib/intro.ts`). While it shows, the work's name sits under it (`html.head-cursor` in gallery.css).
- `components/shop/` — Stripe pieces (sold dot, buy block, `/api/sold`).
- Type: IBM Plex Mono everywhere, self-hosted in public/fonts/plex-mono (Latin-1 cuts).
- `/upload` (`components/admin/`, `app/api/admin/`, `lib/admin/`) — phone upload page; every save is a GitHub commit via the git-data API. Setup in UPLOAD.md. Entries can carry `"hidden": true`.

`npm run dev`, `npm run build`, `npm run lint`. No tests.
