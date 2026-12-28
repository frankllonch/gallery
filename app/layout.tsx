import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gallery — Frank Llonch",
  description: "Paintings, drawings and animations by Frank Llonch.",
};

/* The menu lives inside the gallery (components/gallery/panel.tsx): it drives the world and the filters. */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* The white tshirt, put back on before the first paint so a returning visitor sees no flash of black. */}
        <script
          dangerouslySetInnerHTML={{
            __html: `try{if(localStorage.getItem("tshirt")==="white")document.documentElement.dataset.theme="light"}catch(e){}`,
          }}
        />
      </head>
      <body>{children}</body>
    </html>
  );
}
