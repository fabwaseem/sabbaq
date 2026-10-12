import localFont from "next/font/local";

/** Plus Jakarta Sans, variable, Latin. Self-hosted (SIL OFL). */
export const jakarta = localFont({
  src: "./fonts/PlusJakartaSans.woff2",
  variable: "--font-jakarta",
  display: "swap",
  weight: "400 700",
  adjustFontFallback: "Arial",
  preload: true,
});

/** IBM Plex Mono for figures, timers, and short labels. Self-hosted (SIL OFL). */
export const plexMono = localFont({
  src: [
    { path: "./fonts/IBMPlexMono-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexMono-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBMPlexMono-600.woff2", weight: "600", style: "normal" },
  ],
  variable: "--font-plex-mono",
  display: "optional",
  adjustFontFallback: false,
  preload: false,
});

/** Cairo, variable, Arabic only. Self-hosted (SIL OFL). Loaded on Arabic pages only. */
export const cairo = localFont({
  src: "./fonts/Cairo-Arabic.woff2",
  variable: "--font-cairo",
  display: "swap",
  weight: "200 900",
  adjustFontFallback: "Arial",
  preload: false,
});
