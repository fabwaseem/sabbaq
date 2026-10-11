import { Shell } from "../chrome/Shell";
import { Hero } from "./Hero";
import { LeadLeak } from "./LeadLeak";
import { HowItWorks } from "./HowItWorks";
import { Demo } from "./Demo";
import { Pilot } from "./Pilot";
import { Book } from "./Book";
import { JsonLd } from "../content/JsonLd";
import { getCopy, getFormCopy } from "@/lib/copy";
import { site, type Locale } from "@/lib/config";
import { homeGraph } from "@/lib/seo";

export function Home({ locale }: { locale: Locale }) {
  const copy = getCopy(locale);
  const form = getFormCopy(locale);
  return (
    <Shell locale={locale} copy={copy}>
      <JsonLd graph={homeGraph(site.siteUrl, locale)} />
      <main id="content" className="home">
        <Hero locale={locale} copy={copy} />
        <LeadLeak locale={locale} copy={copy} />
        <HowItWorks locale={locale} copy={copy} />
        <Demo locale={locale} copy={copy} videoId={site.videoId} />
        <Pilot locale={locale} copy={copy} />
        <Book locale={locale} copy={copy} form={form} />
      </main>
    </Shell>
  );
}
