import type { ReactNode } from "react";
import { ConsentBar } from "./ConsentBar";
import { Footer } from "./Footer";
import { Nav } from "./Nav";
import { publicAnalytics } from "@/lib/analytics";
import type { Locale } from "@/lib/config";

export function Shell({ locale, langHref, children }: { locale: Locale; langHref: string; children: ReactNode }) {
  const gaId = publicAnalytics().gaId;
  return (
    <>
      <Nav locale={locale} langHref={langHref} />
      {children}
      <Footer locale={locale} langHref={langHref} />
      {gaId ? <ConsentBar locale={locale} measurementId={gaId} /> : null}
    </>
  );
}
