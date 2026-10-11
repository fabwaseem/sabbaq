import type { Metadata } from "next";
import { Container, Section } from "@/components/ui/primitives";
import "@/styles/sabbaq.css";
import "@/styles/site.css";

export const metadata: Metadata = {
  title: "Page not found.",
  robots: { index: false, follow: false },
};

export default function NotFound() {
  return (
    <html lang="en">
      <body className="page">
        <Section variant="prose" className="miss">
          <Container>
            <span className="kick">404</span>
            <h1>Page not found.</h1>
            <p className="stub">The link may be old, or the page has moved.</p>
            <a className="btn btn-dark" href="/en">
              Back to home
            </a>
          </Container>
        </Section>
      </body>
    </html>
  );
}
