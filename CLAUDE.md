# CLAUDE.md

The gallery site (Next.js 16 App Router, React 19, Tailwind 4). The projects site is a separate repo, `frankllonch/personal_page`, deliberately not linked from here. The CV is served from public/cv.pdf.

- `content/artwork.json` + `public/artwork/` — the only things to touch to add work.
- `lib/artwork.ts` — server-only loader: measures images (sharp) and MP4/MOV (tkhd), prefers `<file>.opt.webp` twins written by `scripts/build-artwork.mjs` (prebuild; twins are gitignored).
- `components/gallery/` — the grid, pointer label and lightbox; `gal-` class selectors on purpose.
- `/upload` (`components/admin/`, `app/api/admin/`, `lib/admin/`) — phone upload page; every save is a GitHub commit via the git-data API. Setup in UPLOAD.md. Entries can carry `"hidden": true`.
- `components/wierdtext.tsx` — GSAP scramble used by the top bar.

`npm run dev`, `npm run build`, `npm run lint`. No tests.
