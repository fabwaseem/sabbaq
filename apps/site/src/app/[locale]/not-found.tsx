"use client";

import { useParams } from "next/navigation";
import { AppLink } from "@/components/chrome/AppLink";
import { Arrow } from "@/components/Icons";
import { Shell } from "@/components/chrome/Shell";
import { Container, Section } from "@/components/ui/primitives";
import { getCopy } from "@/lib/copy";
import type { Locale } from "@/lib/config";
import { text, type Dict } from "@/lib/types";

export default function NotFound() {
  const params = useParams<{ locale?: string }>();
  const locale: Locale = params?.locale === "ar" ? "ar" : "en";
  const copy = getCopy(locale);
  const ui = copy.ui as Dict;
  return (
    <Shell locale={locale} copy={copy} legal>
      <main id="content">
        <Section variant="prose">
          <Container>
            <span className="kick">404</span>
            <h1>{text(ui["404_h"])}</h1>
            <p className="stub">{text(ui["404_p"])}</p>
            <AppLink className="back" href={`/${locale}`}>
              {text(ui["404_btn"])}
              <span className="ic-nest">
                <Arrow />
              </span>
            </AppLink>
          </Container>
        </Section>
      </main>
    </Shell>
  );
}
