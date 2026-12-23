"use client";

import Scramble from "@/components/scramble";

/** Where the choice is kept between visits. Black is the default and is never stored. */
export const TSHIRT_KEY = "tshirt";

/**
 * Black tshirt / white tshirt: the dark/light switch, ported from the
 * personal page. The label names the tshirt you'd change into. Which label
 * shows is decided in CSS (`.when-dark` / `.when-light` in globals.css), so
 * the server render is right whichever tshirt the visitor wore last time; the
 * script in app/layout.tsx puts the white one back on before the first paint.
 */
export default function ThemeToggle({ className = "" }: { className?: string }) {
  const swap = () => {
    const root = document.documentElement;
    const white = root.dataset.theme !== "light";
    if (white) root.dataset.theme = "light";
    else delete root.dataset.theme;
    try {
      if (white) localStorage.setItem(TSHIRT_KEY, "white");
      else localStorage.removeItem(TSHIRT_KEY);
    } catch {}
  };

  return (
    <button type="button" onClick={swap} className={`tshirt ${className}`}>
      <svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" className="tshirt-icon">
        <path
          d="M8.5 3.5 3 6.5l2 4.2 2.2-1V20.5h9.6V9.7l2.2 1 2-4.2-5.5-3a3.5 3.5 0 0 1-7 0Z"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.4"
          strokeLinejoin="round"
        />
      </svg>
      <span className="when-dark">
        <span className="sr-only">Dark mode on. Switch to the white tshirt</span>
        <span aria-hidden="true" className="tshirt-label"><Scramble text="White tshirt" /></span>
      </span>
      <span className="when-light">
        <span className="sr-only">Light mode on. Switch to the black tshirt</span>
        <span aria-hidden="true" className="tshirt-label"><Scramble text="Black tshirt" /></span>
      </span>
    </button>
  );
}
