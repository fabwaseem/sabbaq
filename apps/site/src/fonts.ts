import localFont from "next/font/local";

/** Geist, Latin, same family as the product app. Self-hosted (SIL OFL). */
export const geist = localFont({
  src: "./fonts/Geist.woff2",
  variable: "--font-geist-sans",
  display: "swap",
  weight: "400 700",
  adjustFontFallback: "Arial",
  preload: true,
});

/** Geist Mono for prices, timers and phone numbers. Self-hosted (SIL OFL). */
export const geistMono = localFont({
  src: "./fonts/GeistMono.woff2",
  variable: "--font-geist-mono",
  display: "swap",
  weight: "400 600",
  adjustFontFallback: false,
  preload: false,
});

/** Readex Pro for Arabic. Self-hosted (SIL OFL). Loaded on Arabic pages. */
export const readex = localFont({
  src: "./fonts/ReadexPro.woff2",
  variable: "--font-readex-pro",
  display: "swap",
  weight: "400 700",
  adjustFontFallback: "Arial",
  preload: false,
});
