import { AppLink } from "@/components/AppLink";

export default function NotFound() {
  return (
    <main id="content" className="page">
      <div className="wrap prose">
        <p className="eyebrow">404</p>
        <h1>Page not found.</h1>
        <p className="lede">The link may be old, or the page has moved.</p>
        <AppLink className="btn btn-forest" href="/en">
          Back to home
        </AppLink>
      </div>
    </main>
  );
}
