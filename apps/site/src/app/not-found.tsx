import type { Metadata } from "next";
import { geist } from "@/fonts";

export const metadata: Metadata = {
  title: "Page not found.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <html lang="en" className={geist.variable}>
      <body
        style={{
          fontFamily: "var(--font-geist-sans), ui-sans-serif, system-ui, sans-serif",
          background: "#F5F5F2",
          color: "#111315",
          margin: 0,
          WebkitFontSmoothing: "antialiased",
        }}
      >
        <main style={{ maxWidth: 760, margin: "0 auto", padding: "20vh 24px 96px" }}>
          <p
            style={{
              display: "inline-flex",
              alignItems: "center",
              height: 30,
              margin: 0,
              padding: "0 13px",
              borderRadius: 999,
              background: "#FFFFFF",
              boxShadow: "inset 0 0 0 1px #E4E4DF",
              color: "#C2410C",
              fontSize: 12.5,
              fontWeight: 600,
            }}
          >
            404
          </p>
          <h1
            style={{
              margin: "24px 0 0",
              fontSize: "clamp(40px, 6vw, 72px)",
              lineHeight: 1,
              letterSpacing: "-0.045em",
              fontWeight: 600,
            }}
          >
            Page not found.
          </h1>
          <p style={{ margin: "24px 0 0", maxWidth: "36ch", color: "#5E6266", fontSize: 19, lineHeight: 1.55 }}>
            The link may be old, or the page has moved.
          </p>
          <a
            href="/en"
            style={{
              display: "inline-flex",
              alignItems: "center",
              marginTop: 36,
              height: 54,
              background: "#111315",
              color: "#F2F2EE",
              textDecoration: "none",
              fontWeight: 600,
              borderRadius: 999,
              padding: "0 26px",
            }}
          >
            Back to home
          </a>
        </main>
      </body>
    </html>
  );
}
