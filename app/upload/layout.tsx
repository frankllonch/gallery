import type { Metadata, Viewport } from "next";

export const metadata: Metadata = {
  title: "Upload — Gallery",
  robots: { index: false, follow: false },
  // "Add to Home Screen" opens it full screen, like an app.
  appleWebApp: { capable: true, title: "Upload", statusBarStyle: "default" },
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function UploadLayout({ children }: { children: React.ReactNode }) {
  return children;
}
