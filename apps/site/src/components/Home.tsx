import { Shell } from "./Shell";
import { Hero } from "./Hero";
import { LeadLeak } from "./LeadLeak";
import { HowItWorks } from "./HowItWorks";
import { Demo } from "./Demo";
import { Pilot } from "./Pilot";
import { Book } from "./Book";
import { JsonLd } from "./JsonLd";
import { getCopy, getFormCopy } from "@/lib/copy";
import { site, type Locale } from "@/lib/config";

export function Home({ locale }: { locale: Locale }) {
  const copy = getCopy(locale);
  const form = getFormCopy(locale);
  return (
    <Shell locale={locale} copy={copy}>
      <JsonLd url={`${site.siteUrl}/${locale}`} />
      <main id="content">
        <Hero locale={locale} copy={copy} />
        <LeadLeak copy={copy} />
        <HowItWorks locale={locale} copy={copy} />
        <Demo locale={locale} copy={copy} videoId={site.videoId} />
        <Pilot copy={copy} />
        <Book locale={locale} copy={copy} form={form} />
      </main>
    </Shell>
  );
}
