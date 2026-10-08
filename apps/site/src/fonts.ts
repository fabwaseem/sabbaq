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
  display: "optional",
  weight: "400 600",
  adjustFontFallback: false,
  preload: false,
});

export const readex = localFont({
  src: "./fonts/ReadexPro.woff2",
  variable: "--font-readex-pro",
  display: "swap",
  weight: "400 700",
  adjustFontFallback: "Arial",
  preload: false,
});
