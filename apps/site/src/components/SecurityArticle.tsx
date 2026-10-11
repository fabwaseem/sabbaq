import { AppLink } from "./AppLink";
import { DeckArticle } from "./DeckArticle";
import { AccessDiagram, AuditLog } from "./Snippets";
import { Check, Cross } from "./Icons";
import { balanceCols, Card, Container, Grid, Section, SectionHeader } from "./ui/primitives";
import { EmailText } from "./EmailText";
import { site, type Locale } from "@/lib/config";
import { slot, slotList, TRUST_YES_ORDER, trustYes } from "@/lib/deck";
import { webPageNode } from "@/lib/seo";
import { backupLine, hostingLine } from "@/lib/site-numbers";

const HOST_SLOTS = [3, 4, 7, 5, 6] as const;

function IconCards({ items, mark = "check" }: { items: string[]; mark?: "check" | "cross" }) {
  const visible = items.filter(Boolean);
  const Icon = mark === "cross" ? Cross : Check;
  return (
    <Grid cols={balanceCols(visible.length)}>
      {visible.map((body) => (
        <Card className="icon-card" key={body}>
          <Icon className={mark === "cross" ? "ic is-no" : "ic"} />
          <p>
            <EmailText text={body} />
          </p>
        </Card>
      ))}
    </Grid>
  );
}

function opsTitles(heading: string): [string, string, string] {
  const latin = heading.split(/,\s*|\sand\s/).map((part) => part.trim()).filter(Boolean);
  if (latin.length >= 3) {
    return latin.slice(0, 3).map((part) => part.charAt(0).toUpperCase() + part.slice(1)) as [string, string, string];
  }
  const arabic = heading
    .split(/(?=وال)/)
    .map((part) => part.replace(/^و/, "").trim())
    .filter(Boolean);
  if (arabic.length >= 3) return arabic.slice(0, 3) as [string, string, string];
  return [heading, heading, heading];
}

export function SecurityArticle({ locale }: { locale: Locale }) {
  const links = slotList(locale, "sec.links");
  const hrefs = [`/${locale}/privacy`, `/${locale}/dpa`, `/${locale}/privacy`];
  const ar = locale === "ar";
  return (
    <DeckArticle
      locale={locale}
      path="/security"
      h1={slot(locale, "sec.h1")}
      lede={slot(locale, "sec.sub")}
      eyebrow={ar ? "الأمان" : "Security"}
      closeKicker={ar ? "التالي" : "Next"}
      graph={[
        webPageNode({
          siteUrl: site.siteUrl,
          locale,
          path: "/security",
          name: slot(locale, "sec.seo.h1"),
          description: slot(locale, "sec.seo.meta"),
        }),
      ]}
      closeH={slot(locale, "sec.close.h2")}
      closeBody={slot(locale, "sec.close.body")}
      closeCta={slot(locale, "sec.close.cta")}
    >
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "الاستضافة" : "Hosting"} title={slot(locale, "sec.host.h2")} />
          <IconCards items={[hostingLine(locale, "primary"), hostingLine(locale, "knowledge"), ...HOST_SLOTS.map((n) => slot(locale, `sec.host.${n}`))]} />
          <p className="fine">
            <AppLink href={`/${locale}/privacy`}>{slot(locale, "sec.host.link")}</AppLink>
          </p>
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "التشغيل" : "Operations"} title={slot(locale, "sec.ops.h2")} />
          <Grid cols={3}>
            {([backupLine(locale), slot(locale, "sec.ops.incident"), slot(locale, "sec.ops.disclose")] as const).map((body, index) => (
              <Card className="icon-card" key={body}>
                <Check />
                <h3>{opsTitles(slot(locale, "sec.ops.h2"))[index]}</h3>
                <p>
                  <EmailText text={body} />
                </p>
              </Card>
            ))}
          </Grid>
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "التشفير" : "Encryption"} title={slot(locale, "sec.enc.h2")} />
          <div className="snippet-row">
            <AccessDiagram locale={locale} />
            <AuditLog locale={locale} />
          </div>
          <IconCards items={[1, 2, 3, 4, 5].map((n) => slot(locale, `sec.enc.${n}`))} />
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "بياناتكم" : "Your data"} title={slot(locale, "sec.data.h2")} />
          <IconCards items={[1, 2, 3, 4, 5, 6].map((n) => slot(locale, `sec.data.${n}`))} />
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "الضوابط" : "Guardrails"} title={slot(locale, "sec.ai.h2")} />
          <Grid cols={2}>
            <Card className="icon-card">
              <Check />
              <h3>{slot(locale, "sec.ai.h2").split(/,|،/)[0]}</h3>
              <p>{slot(locale, "sec.ai.body")}</p>
            </Card>
            <Card className="icon-card">
              <Check />
              <h3>OpenAI</h3>
              <p>{slot(locale, "sec.ai.train")}</p>
            </Card>
          </Grid>
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "الحد" : "The line"} title={slot(locale, "sec.check.h2")} />
          <Grid className="trust-grid" cols={2}>
            <article className="trust">
              <h3>{slot(locale, "sec.check.col1")}</h3>
              <ul>
                {TRUST_YES_ORDER.map((n) => {
                  const line = trustYes(locale, n);
                  return line ? (
                    <li key={n}>
                      <Check />
                      <span>{line}</span>
                    </li>
                  ) : null;
                })}
              </ul>
            </article>
            <article className="trust never">
              <h3>{slot(locale, "sec.check.col2")}</h3>
              <ul>
                {[1, 2, 3, 4, 5].map((n) => (
                  <li key={n}>
                    <Cross />
                    <span>{slot(locale, `sec.check.n${n}`)}</span>
                  </li>
                ))}
              </ul>
            </article>
          </Grid>
        </Container>
      </Section>
      <Section>
        <Container>
          <SectionHeader kicker={ar ? "ما لا ندّعيه" : "Not claimed"} title={slot(locale, "sec.no.h2")} />
          <IconCards mark="cross" items={[1, 2, 3].map((n) => slot(locale, `sec.no.${n}`))} />
          <p className="fine">
            {links.map((label, index) => (
              <span key={label}>
                {index > 0 ? " · " : null}
                {index === 2 ? label : <AppLink href={hrefs[index]}>{label}</AppLink>}
              </span>
            ))}
          </p>
        </Container>
      </Section>
    </DeckArticle>
  );
}
