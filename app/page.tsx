import Face from "@/components/face";
import Gallery from "@/components/gallery/gallery";
import Loader from "@/components/loader";
import { loadArtworks } from "@/lib/artwork";

/**
 * The gallery. A Server Component: the artwork list is read and the images
 * measured here, at build time, and only the finished records reach the
 * client. To add a work, see content/artwork.json.
 */
export default async function GalleryPage() {
  const items = await loadArtworks();
  return (
    <>
      {/* The overlay is removed by its own script; without JS it must not trap the page. */}
      <noscript>
        <style>{`#intro-loader{display:none!important}`}</style>
      </noscript>
      <Loader />
      <Gallery items={items} />
      {/* The cursor. Here and not in the layout, so the upload page keeps the arrow. */}
      <Face />
    </>
  );
}
