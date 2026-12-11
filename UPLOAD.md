# Upload from the phone

`/upload` is a private page for adding work from a phone: pick photos or a
video, fill in the details, tap **Publish**. It's live on the site about a
minute later. The same page edits, hides, reorders and deletes works.

## How it works

Every save is an ordinary commit to this repo, the same as editing
`content/artwork.json` by hand. The page adds the files under `public/artwork/`,
changes the JSON, and Vercel deploys that commit like any other push. Git stays
the only copy of the gallery, so there's no database or file storage to pay for
or keep in sync.

- **Photos** are turned, cropped and shrunk on the phone, to WebP (or JPEG on
  Safari) at most 2400 px, before they're sent.
- **Videos** are re-encoded on the phone to H.264 MP4 sized to fit under 4 MB
  (Vercel won't take more in one request). A short loop stays in full HD and a
  long one drops to 720p. Anything over about 2 minutes is refused. Use Safari
  or Chrome.
- New works go **on top**. **Hidden** keeps a work in the JSON (`"hidden": true`)
  but off the site.
- The shop fields (`price`, `buy`, `sold`) are the same ones described in SHOP.md.
- Deleting a work also removes its files, unless another work still uses them.

## One-time setup

1. **Make a GitHub token** at github.com → Settings → Developer settings →
   Fine-grained tokens → *Generate new token*:
   - Repository access: **Only select repositories → gallery**
   - Permissions: **Contents: Read and write**, **Deployments: Read-only**
   - Expiration: whatever you like (a year is fine). When it expires, uploads
     stop with an error until you put in a new one.
2. **In Vercel**, go to the gallery project → Settings → Environment Variables,
   and add both for **Production** (and Preview if you want to test there):
   - `GITHUB_TOKEN`: the token from step 1
   - `UPLOAD_PASSWORD`: a long password (8+ characters). Changing it logs
     every phone out.
3. **Redeploy** (Deployments → ⋯ → Redeploy), so the variables apply.
4. On the phone, open `https://<your-site>/upload` in Safari, log in, then
   **Share → Add to Home Screen**. It opens full screen like an app, and stays
   logged in for 90 days.

Optional: `GITHUB_REPO` (owner/name) and `GITHUB_BRANCH`. By default the page
writes to the repo and branch Vercel deployed from, so a preview deploy writes
to its own branch and never to main.

## On the laptop

The phone pushes to `main`, so run `git pull` before you edit the gallery on the
laptop. If you have uncommitted changes to `content/artwork.json`, commit
them first, or the pull will stop on a conflict.
