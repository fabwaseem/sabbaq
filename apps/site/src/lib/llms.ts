import { brand } from "./brand-facts";
import { slot } from "./deck";
import { aed, backupLine, hostingLine, siteNumbers, usd } from "./site-numbers";
import { LEGAL_KINDS, legalDoc } from "@/content/legal";
import { allDocuments, hubCopy, pathFor, presentDocument, publishedIn } from "@/content/seo";
import type { Locale } from "./config";

function pageLines(siteUrl: string, full: boolean): string[] {
  const lines: string[] = [];
  const locales: Locale[] = ["en", "ar"];
  lines.push(`- [Home (English)](${siteUrl}/en): ${brand.description}`);
  lines.push(`- [Home (Arabic)](${siteUrl}/ar): ${brand.descriptionAr}`);
  lines.push(`- [Pricing (English)](${siteUrl}/en/pricing): Starter, Growth, Scale and Enterprise plans. Setup is free.`);
  lines.push(`- [Pricing (Arabic)](${siteUrl}/ar/pricing): باقات الأساسية والنمو والتوسّع والمؤسسات. الإعداد مجاني.`);
  lines.push(`- [How it works](${siteUrl}/en/how-it-works): ${siteNumbers.sla} SLA default. Seven setup steps, listings and AI knowledge optional.`);
  lines.push(`- [طريقة العمل](${siteUrl}/ar/how-it-works): مهلة ${siteNumbers.sla}. سبع خطوات، والعقارات ومعرفة المساعد اختياريتان.`);
  lines.push(`- [Guarantee](${siteUrl}/en/guarantee): Median first reply under ${siteNumbers.guaranteeMinutes} minutes in a paid month with at least ${siteNumbers.guaranteeMinLeads} leads, or that month's fee back.`);
  lines.push(`- [الضمان](${siteUrl}/ar/guarantee): وسيط زمن الرد أقل من ${siteNumbers.guaranteeMinutes} دقائق في شهر مدفوع يضم ${siteNumbers.guaranteeMinLeads} عميلاً فأكثر، أو تُعاد رسوم الشهر.`);
  lines.push(`- [Security](${siteUrl}/en/security): ${hostingLine("en", "primary")} ${backupLine("en")}`);
  lines.push(`- [الأمان](${siteUrl}/ar/security): ${hostingLine("ar", "primary")} ${backupLine("ar")}`);
  lines.push(`- [Property Finder and Bayut](${siteUrl}/en/property-finder-bayut-leads): Email forwarding is the supported route. No portal API.`);
  lines.push(`- [بروبرتي فايندر وبيوت](${siteUrl}/ar/property-finder-bayut-leads): تحويل بريد العملاء هو المسار المدعوم. لا واجهة برمجة للبوابات.`);
  lines.push(`- [Book a demo](${siteUrl}/en/book): Plain Calendly link. No embed.`);
  lines.push(`- [احجزوا عرضاً](${siteUrl}/ar/book): رابط Calendly مباشر بلا تضمين.`);
  lines.push(`- [Full text for models](${siteUrl}/llms-full.txt)`);
  for (const kind of LEGAL_KINDS) {
    for (const locale of locales) {
      const doc = legalDoc(kind, locale);
      lines.push(`- [${doc.title}](${siteUrl}/${locale}/${kind}): ${doc.description}`);
    }
  }
  for (const kind of ["faq", "compare"] as const) {
    for (const locale of locales) {
      const hub = hubCopy(kind, locale);
      if (hub.status !== "published") continue;
      const path = kind === "faq" ? "faq" : "compare";
      lines.push(`- [${hub.title}](${siteUrl}/${locale}/${path}): ${hub.description}`);
    }
  }
  for (const doc of allDocuments().map(presentDocument)) {
    for (const locale of locales) {
      if (doc[locale].status !== "published") continue;
      const url = `${siteUrl}/${locale}${pathFor(doc)}`;
      const summary = full ? doc[locale].answer.replace(/<[^>]+>/g, "") : doc[locale].description;
      lines.push(`- [${doc[locale].title}](${url}): ${summary}`);
    }
  }
  return lines;
}

export function llmsText(siteUrl: string): string {
  return [
    `# ${brand.name} (${brand.nameAr})`,
    `> ${brand.description}`,
    "",
    `- Name: ${brand.name}`,
    `- Arabic name: ${brand.nameAr}`,
    `- Slogan: ${brand.slogan}`,
    `- Arabic slogan: ${brand.sloganAr}`,
    `- Audience: ${brand.audience}`,
    `- Location: ${brand.location}`,
    `- Contact: ${brand.contact}`,
    `- SLA default: ${siteNumbers.sla}`,
    `- Plans, USD excluding VAT: Starter ${usd(siteNumbers.plans.starter.price)} (${siteNumbers.plans.starter.agents} agents, ${siteNumbers.plans.starter.numbers} number, ${aed(siteNumbers.plans.starter.conversations)} conversations); Growth ${usd(siteNumbers.plans.growth.price)} (${siteNumbers.plans.growth.agents} agents, ${siteNumbers.plans.growth.numbers} number, ${aed(siteNumbers.plans.growth.conversations)} conversations); Scale ${usd(siteNumbers.plans.scale.price)} (unlimited agents, ${siteNumbers.plans.scale.numbers} numbers, ${aed(siteNumbers.plans.scale.conversations ?? 0)} conversations); Enterprise from ${usd(siteNumbers.plans.enterprise.price)} (unlimited agents, up to ${siteNumbers.plans.enterprise.numbers} numbers, custom conversations).`,
    `- Trial: ${siteNumbers.trialDays} days on every plan (${siteNumbers.trial.agents} agents, ${siteNumbers.trial.numbers} WhatsApp number, ${siteNumbers.trial.conversations} conversations). Soft cap: replies continue, no overage. Subscribe and add a card. Nothing is charged for 7 days, then the plan you chose is billed unless you cancel.`,
    `- Annual: pay ${siteNumbers.annual.payMonths} months, get ${siteNumbers.annual.receiveMonths} (${usd(siteNumbers.plans.starter.price * siteNumbers.annual.payMonths)}, ${usd(siteNumbers.plans.growth.price * siteNumbers.annual.payMonths)} and ${usd(siteNumbers.plans.scale.price * siteNumbers.annual.payMonths)} a year).`,
    `- Extra conversations: ${usd(siteNumbers.overage.usd)} per ${siteNumbers.overage.per}, billed after the month closes, paid plans only.`,
    `- Custom CRM integration: ${usd(siteNumbers.crmUsd)} one-off.`,
    "",
    "## Pages",
    ...pageLines(siteUrl, false),
    "",
  ].join("\n");
}

export function llmsFullText(siteUrl: string): string {
  const published = publishedIn("faq", "en").length + publishedIn("compare", "en").length;
  return [
    `# ${brand.name} (${brand.nameAr})`,
    `> ${brand.description}`,
    "",
    "Published pages only. Draft pages are omitted until their status is published.",
    `Published English FAQ and comparison pages in this file: ${published}.`,
    "",
    `- Audience: ${brand.audience}`,
    `- Location: ${brand.location}`,
    `- Contact: ${brand.contact}`,
    `- SLA default: ${siteNumbers.sla}`,
    `- Plans, USD excluding VAT: Starter ${usd(siteNumbers.plans.starter.price)}, Growth ${usd(siteNumbers.plans.growth.price)}, Scale ${usd(siteNumbers.plans.scale.price)}, Enterprise from ${usd(siteNumbers.plans.enterprise.price)}.`,
    "",
    "## Pages",
    ...pageLines(siteUrl, true),
    "",
    "## Live page text",
    ...[
      "home.s03.h1",
      "home.s03.sub",
      "pricing.d1.h1",
      "pricing.d1.sub",
      "pricing.d1.x.over",
      "pricing.d1.f.invoice",
      "hiw.h1",
      "hiw.setup.h2",
      "guar.h1",
      "guar.m.email",
      "sec.h1",
      "sec.ops.backup",
      "pfb.h1",
      "pfb.no.body",
      "pfb.faq.a5",
    ].map((id) => (id === "sec.ops.backup" ? backupLine("en") : slot("en", id))),
    "",
  ].join("\n");
}
