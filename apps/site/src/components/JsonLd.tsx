export function JsonLd({ url }: { url: string }) {
  const data = {
    "@context": "https://schema.org",
    "@type": "Organization",
    name: "Sabbaq",
    alternateName: "سبّاق",
    url,
    logo: new URL("/icon-512.png", url).toString(),
  };
  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: JSON.stringify(data) }} />;
}
