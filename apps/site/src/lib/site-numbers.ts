/**
 * Every public number. Home, pricing, FAQ, JSON-LD and llms.txt read this
 * object (B2-02). The find-strings below are the Copy Deck v1.3.4 literals;
 * the replacements are formatted from this object, so a config change
 * rewrites every page that still carries the deck's original digits.
 */
export const siteNumbers = {
  peg: 3.6725,
  plans: {
    starter: { price: 790, agents: 5, numbers: 1, conversations: 300 },
    growth: { price: 1490, agents: 20, numbers: 1, conversations: 1000 },
    scale: { price: 2990, agents: null, numbers: 3, conversations: 3000 },
    enterprise: { price: 4990, agents: null, numbers: 10, conversations: null },
  },
  trialDays: 14,
  trial: { agents: 5, numbers: 1, conversations: 100 },
  foundingTrialDays: 30,
  founding: {
    total: 10,
    endsAt: "2026-12-31T20:00:00.000Z",
    endsLabel: { en: "31 Dec 2026", ar: "31 ديسمبر 2026" },
  },
  overage: { aed: 50, per: 100 },
  /** Clock shown on SLA alarms. The mock's "4:12" is a demo time, not this default. */
  sla: "5:00",
  guaranteeMinutes: 5,
  guaranteeMinLeads: 20,
  crmAed: 1500,
  annual: { payMonths: 10, receiveMonths: 12 },
  legal: { version: "1.0", effective: "2026-10-11" },
} as const;

export type SiteNumbers = typeof siteNumbers;

export function aed(amount: number): string {
  return amount.toLocaleString("en-US");
}

export function usdFromAed(amount: number, numbers: SiteNumbers = siteNumbers): string {
  return String(Math.round(amount / numbers.peg));
}

export function foundingScope(locale: "en" | "ar", numbers: SiteNumbers = siteNumbers): string {
  const total = numbers.founding.total;
  const date = numbers.founding.endsLabel[locale];
  if (locale === "ar") return `لأول ${total} وكالات أو حتى ${date}، أيهما أسبق`;
  return `the first ${total} brokerages or until ${date}, whichever comes first`;
}

function pairs(numbers: SiteNumbers): Array<[string, string]> {
  const p = numbers.plans;
  const g = numbers.guaranteeMinLeads;
  const trial = numbers.trialDays;
  const foundingDays = numbers.foundingTrialDays;
  const total = numbers.founding.total;
  return [
    ["AED 4,990", `AED ${aed(p.enterprise.price)}`],
    ["AED 2,990", `AED ${aed(p.scale.price)}`],
    ["AED 1,500", `AED ${aed(numbers.crmAed)}`],
    ["AED 1,490", `AED ${aed(p.growth.price)}`],
    ["AED 790", `AED ${aed(p.starter.price)}`],
    ["AED 50 per 100", `AED ${numbers.overage.aed} per ${numbers.overage.per}`],
    ["50 درهماً لكل 100", `${numbers.overage.aed} درهماً لكل ${numbers.overage.per}`],
    ["1,500 درهم", `${aed(numbers.crmAed)} درهم`],
    ["790 درهماً", `${aed(p.starter.price)} درهماً`],
    ["from AED 790/month", `from AED ${aed(p.starter.price)}/month`],
    ["From AED 790/month", `From AED ${aed(p.starter.price)}/month`],
    ["Up to 5 agents and 100 lead conversations", `Up to ${numbers.trial.agents} agents and ${aed(numbers.trial.conversations)} lead conversations`],
    ["5 agents and 100 conversations", `${numbers.trial.agents} agents and ${aed(numbers.trial.conversations)} conversations`],
    ["حتى 5 وكلاء و100 محادثة", `حتى ${numbers.trial.agents} وكلاء و${aed(numbers.trial.conversations)} محادثة`],
    ["5 وكلاء و100 محادثة", `${numbers.trial.agents} وكلاء و${aed(numbers.trial.conversations)} محادثة`],
    ["Up to 5 agents", `Up to ${p.starter.agents} agents`],
    ["Up to 20 agents", `Up to ${p.growth.agents} agents`],
    ["5 agents · 1 number · 300 conversations a month", `${p.starter.agents} agents · ${p.starter.numbers} number · ${aed(p.starter.conversations)} conversations a month`],
    ["20 agents · 1 number · 1,000 conversations a month", `${p.growth.agents} agents · ${p.growth.numbers} number · ${aed(p.growth.conversations)} conversations a month`],
    ["Unlimited agents · 3 numbers · 3,000 a month", `Unlimited agents · ${p.scale.numbers} numbers · ${aed(p.scale.conversations ?? 0)} a month`],
    ["Unlimited agents · up to 10 numbers · custom", `Unlimited agents · up to ${p.enterprise.numbers} numbers · custom`],
    ["5 وكلاء · رقم واحد · 300 محادثة شهرياً", `${p.starter.agents} وكلاء · رقم واحد · ${aed(p.starter.conversations)} محادثة شهرياً`],
    ["20 وكيلاً · رقم واحد · 1,000 محادثة شهرياً", `${p.growth.agents} وكيلاً · رقم واحد · ${aed(p.growth.conversations)} محادثة شهرياً`],
    ["وكلاء بلا حد · 3 أرقام · 3,000 محادثة شهرياً", `وكلاء بلا حد · ${p.scale.numbers} أرقام · ${aed(p.scale.conversations ?? 0)} محادثة شهرياً`],
    ["وكلاء بلا حد · حتى 10 أرقام · حسب الاتفاق", `وكلاء بلا حد · حتى ${p.enterprise.numbers} أرقام · حسب الاتفاق`],
    ["300 lead conversations a month", `${aed(p.starter.conversations)} lead conversations a month`],
    ["1,000 lead conversations a month", `${aed(p.growth.conversations)} lead conversations a month`],
    ["3,000 lead conversations a month", `${aed(p.scale.conversations ?? 0)} lead conversations a month`],
    ["1 WhatsApp number · Up to 5 agents · 300 lead conversations a month", `1 WhatsApp number · Up to ${p.starter.agents} agents · ${aed(p.starter.conversations)} lead conversations a month`],
    ["1 WhatsApp number · Up to 20 agents · 1,000 lead conversations a month", `1 WhatsApp number · Up to ${p.growth.agents} agents · ${aed(p.growth.conversations)} lead conversations a month`],
    ["3 WhatsApp numbers · Unlimited agents · 3,000 lead conversations a month", `${p.scale.numbers} WhatsApp numbers · Unlimited agents · ${aed(p.scale.conversations ?? 0)} lead conversations a month`],
    ["Up to 10 WhatsApp numbers", `Up to ${p.enterprise.numbers} WhatsApp numbers`],
    ["14-day shadow-mode trial", `${trial}-day shadow-mode trial`],
    ["standard 14-day trial", `standard ${trial}-day trial`],
    ["14-day trial", `${trial}-day trial`],
    ["30-day free trial", `${foundingDays}-day free trial`],
    ["30-day trial", `${foundingDays}-day trial`],
    ["their 30-day trial", `their ${foundingDays}-day trial`],
    ["30 for founding", `${foundingDays} for founding`],
    ["30 days for founding", `${foundingDays} days for founding`],
    ["Day 14 (30)", `Day ${trial} (${foundingDays})`],
    ["day 14 (30)", `day ${trial} (${foundingDays})`],
    ["تجربة 14 يوماً", `تجربة ${trial} يوماً`],
    ["لمدة 14 يوماً", `لمدة ${trial} يوماً`],
    ["تجربة 30 يوماً", `تجربة ${foundingDays} يوماً`],
    ["تجربة مجانية 30 يوماً", `تجربة مجانية ${foundingDays} يوماً`],
    ["لمدة 30 يوماً", `لمدة ${foundingDays} يوماً`],
    ["(30 للتأسيس", `(${foundingDays} للتأسيس`],
    ["30 للتأسيس", `${foundingDays} للتأسيس`],
    ["under 5 minutes", `under ${numbers.guaranteeMinutes} minutes`],
    ["under 5 min", `under ${numbers.guaranteeMinutes} min`],
    ["أقل من 5 دقائق", `أقل من ${numbers.guaranteeMinutes} دقائق`],
    ["with 20+ leads", `with ${g}+ leads`],
    ["20+ leads", `${g}+ leads`],
    ["at least 20 leads", `at least ${g} leads`],
    ["20 عميلاً فأكثر", `${g} عميلاً فأكثر`],
    ["10 months for 12", `${numbers.annual.payMonths} months for ${numbers.annual.receiveMonths}`],
    ["10 أشهر مقابل 12", `${numbers.annual.payMonths} أشهر مقابل ${numbers.annual.receiveMonths}`],
    ["{x} of 10 left", `{x} of ${total} left`],
    ["بقي {x} من 10", `بقي {x} من ${total}`],
    ["first 10 brokerages", `first ${total} brokerages`],
    ["first 10", `first ${total}`],
    ["10 وكالات", `${total} وكالات`],
    ["31 Dec 2026", numbers.founding.endsLabel.en],
    ["31 ديسمبر 2026", numbers.founding.endsLabel.ar],
  ];
}

/** Longest deck literal first, so "AED 1,500" is not clipped by a shorter token. */
export function applySiteNumbers(text: string, numbers: SiteNumbers = siteNumbers): string {
  const list = [...pairs(numbers)].sort((a, b) => b[0].length - a[0].length);
  let out = text;
  for (const [find, replace] of list) {
    if (find !== replace) out = out.split(find).join(replace);
  }
  const p = numbers.plans;
  const segments = new Map<string, string>([
    ["Up to 5", `Up to ${p.starter.agents}`],
    ["Up to 20", `Up to ${p.growth.agents}`],
    ["Up to 10", `Up to ${p.enterprise.numbers}`],
    ["حتى 5", `حتى ${p.starter.agents}`],
    ["حتى 20", `حتى ${p.growth.agents}`],
    ["حتى 10", `حتى ${p.enterprise.numbers}`],
  ]);
  out = out
    .split(" · ")
    .map((part) => segments.get(part) ?? part)
    .join(" · ");
  return out.replace(/(?<!\d)5:00(?!\d)/g, numbers.sla);
}

export function withNumbers<T>(value: T): T {
  if (typeof value === "string") return applySiteNumbers(value) as T;
  if (Array.isArray(value)) return value.map((item) => withNumbers(item)) as T;
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, item] of Object.entries(value)) out[key] = withNumbers(item);
    return out as T;
  }
  return value;
}
