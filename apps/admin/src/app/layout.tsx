import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { geist, geistMono, readex } from "@/fonts";
import "./globals.css";

export const metadata: Metadata = {
  title: "Sabbaq admin",
  description: "Internal demo desk",
  robots: { index: false, follow: false },
};

export const viewport: Viewport = {
  themeColor: "#F5F5F2",
  width: "device-width",
  initialScale: 1,
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" className={`${geist.variable} ${geistMono.variable} ${readex.variable}`}>
      <body>{children}</body>
    </html>
  );
}
