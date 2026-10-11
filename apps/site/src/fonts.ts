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

/** IBM Plex Sans Arabic. Self-hosted (SIL OFL). Loaded on Arabic pages only. */
export const plexArabic = localFont({
  src: [
    { path: "./fonts/IBMPlexSansArabic-400.woff2", weight: "400", style: "normal" },
    { path: "./fonts/IBMPlexSansArabic-500.woff2", weight: "500", style: "normal" },
    { path: "./fonts/IBMPlexSansArabic-600.woff2", weight: "600", style: "normal" },
    { path: "./fonts/IBMPlexSansArabic-700.woff2", weight: "700", style: "normal" },
  ],
  variable: "--font-plex-arabic",
  display: "swap",
  adjustFontFallback: "Arial",
  preload: false,
});
