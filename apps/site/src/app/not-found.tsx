import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Page not found.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <html lang="en">
      <body style={{ fontFamily: "system-ui, sans-serif", background: "#0B0C0E", color: "#F2F2EE", margin: 0 }}>
        <main style={{ maxWidth: 720, margin: "0 auto", padding: "80px 24px" }}>
          <h1>Page not found.</h1>
          <p>The link may be old, or the page has moved.</p>
          <a href="/en" style={{ color: "#FF6A33" }}>
            Back to home
          </a>
        </main>
      </body>
    </html>
  );
}
