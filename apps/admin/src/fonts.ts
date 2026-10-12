import localFont from "next/font/local";

export const geist = localFont({
  src: "./fonts/Geist.woff2",
  variable: "--font-geist-sans",
  display: "swap",
  weight: "400 700",
  adjustFontFallback: "Arial",
  preload: true,
});

export const geistMono = localFont({
  src: "./fonts/GeistMono.woff2",
  variable: "--font-geist-mono",
  display: "swap",
  weight: "400 600",
  adjustFontFallback: false,
  preload: true,
});

/** Cairo, variable, Arabic only. Self-hosted (SIL OFL). Latin falls through to Geist. */
export const cairo = localFont({
  src: "./fonts/Cairo-Arabic.woff2",
  variable: "--font-cairo",
  display: "swap",
  weight: "200 900",
  adjustFontFallback: "Arial",
  preload: false,
});
