/**
 * Every public number. Home, pricing, FAQ, JSON-LD and llms.txt read this
 * object (B2-02). The find-strings below are the Copy Deck literals; the
 * replacements are formatted from this object, so a config change rewrites
 * every page that still carries those digits.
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
  /** Standard trial. Soft: replies continue, and trials are not billed overage. */
  trial: { agents: 5, numbers: 1, conversations: 100, soft: true },
  foundingTrialDays: 30,
  /** Founding trial: no agent cap, one number, 100 conversations, same soft rule. */
  foundingTrial: { agents: null, numbers: 1, conversations: 100, soft: true },
  founding: {
    total: 10,
    endsAt: "2026-12-31T20:00:00.000Z",
    endsLabel: { en: "31 Dec 2026", ar: "31 ديسمبر 2026" },
  },
  /** One lead with at least one inbound message in the calendar month. */
  conversation: {
    en: "one lead with at least one inbound message in a calendar month",
    ar: "عميل واحد أرسل رسالة واحدة على الأقل خلال شهر ميلادي",
  },
  overage: { aed: 50, per: 100, paidPlansOnly: true },
  /** Owner email when a paid plan reaches these shares of its conversation cap. */
  usageEmailAtPercent: [80, 100],
  /** A trial is emailed once, at this share of the soft cap. */
  trialUsageEmailAtPercent: 100,
  /** Clock shown on SLA alarms. The mock's "4:12" is a demo time, not this default. */
  slaMinutes: 5,
  sla: "5:00",
  guaranteeMinutes: 5,
  guaranteeMinLeads: 20,
  crmAed: 1500,
  annual: { payMonths: 10, receiveMonths: 12 },
  hosting: {
    primaryVendor: "Contabo",
    knowledgeVendor: "Cloudflare R2",
    region: "EU",
    backupRetentionDays: 30,
  },
  legal: { version: "1.0", effective: "2026-10-11" },
} as const;

export type SiteNumbers = typeof siteNumbers;
export type PublicPlanId = keyof SiteNumbers["plans"];
export type SiteLocale = "en" | "ar";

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
    ["5 agents, 1 WhatsApp number and 100 conversations", `${numbers.trial.agents} agents, ${numbers.trial.numbers} WhatsApp number and ${numbers.trial.conversations} conversations`],
    ["Up to 5 agents, 1 number and 100 conversations on the standard 14-day trial", `Up to ${numbers.trial.agents} agents, ${numbers.trial.numbers} number and ${numbers.trial.conversations} conversations on the standard ${trial}-day trial`],
    ["1 number and 100 conversations in their 30-day trial", `${numbers.foundingTrial.numbers} number and ${numbers.foundingTrial.conversations} conversations in their ${foundingDays}-day trial`],
    ["include 1 number and 100 conversations", `include ${numbers.trial.numbers} number and ${numbers.trial.conversations} conversations`],
    ["allow 5 agents", `allow ${numbers.trial.agents} agents`],
    ["Standard: 5 agents", `Standard: ${numbers.trial.agents} agents`],
    ["The standard trial is 14 days", `The standard trial is ${trial} days`],
    ["get 30 days", `get ${foundingDays} days`],
    ["no agent cap, with 1 WhatsApp number and 100 conversations", `no agent cap, with ${numbers.foundingTrial.numbers} WhatsApp number and ${numbers.foundingTrial.conversations} conversations`],
    ["no agent cap, 1 WhatsApp number and 100 conversations", `no agent cap, ${numbers.foundingTrial.numbers} WhatsApp number and ${numbers.foundingTrial.conversations} conversations`],
    ["1 WhatsApp number and 100 conversations, a soft cap", `${numbers.foundingTrial.numbers} WhatsApp number and ${numbers.foundingTrial.conversations} conversations, a soft cap`],
    ["5 وكلاء، ورقم واتساب واحد، و100 محادثة", `${numbers.trial.agents} وكلاء، ورقم واتساب واحد، و${numbers.trial.conversations} محادثة`],
    ["حتى 5 وكلاء ورقم واحد و100 محادثة", `حتى ${numbers.trial.agents} وكلاء ورقم واحد و${numbers.trial.conversations} محادثة`],
    ["رقماً واحداً و100 محادثة", `رقماً واحداً و${numbers.trial.conversations} محادثة`],
    ["ورقم واحد و100 محادثة خلال تجربتها لمدة 30 يوماً", `ورقم واحد و${numbers.foundingTrial.conversations} محادثة خلال تجربتها لمدة ${foundingDays} يوماً`],
    ["القياسية: 5 وكلاء", `القياسية: ${numbers.trial.agents} وكلاء`],
    ["القياسية 5 وكلاء", `القياسية ${numbers.trial.agents} وكلاء`],
    ["مدتها 14 يوماً", `مدتها ${trial} يوماً`],
    ["أو 30 يوماً للوكالات المؤسِّسة", `أو ${foundingDays} يوماً للوكالات المؤسِّسة`],
    ["دون حد لعدد الوكلاء، ورقم واتساب واحد، و100 محادثة", `دون حد لعدد الوكلاء، ورقم واتساب واحد، و${numbers.foundingTrial.conversations} محادثة`],
    ["مع رقم واتساب واحد و100 محادثة", `مع رقم واتساب واحد و${numbers.foundingTrial.conversations} محادثة`],
    ["ورقم واتساب واحد و100 محادثة", `ورقم واتساب واحد و${numbers.foundingTrial.conversations} محادثة`],
    ["The 100 conversations", `The ${numbers.trial.conversations} conversations`],
    ["المحادثات الـ100", `المحادثات الـ${numbers.trial.conversations}`],
    ["The owner gets an email at 100% of those conversations", `The owner gets an email at ${numbers.trialUsageEmailAtPercent}% of those conversations`],
    ["A trial emails the owner once, at 100%", `A trial emails the owner once, at ${numbers.trialUsageEmailAtPercent}%`],
    ["A trial is emailed once, at 100%", `A trial is emailed once, at ${numbers.trialUsageEmailAtPercent}%`],
    ["عند بلوغ 100% من هذه المحادثات", `عند بلوغ ${numbers.trialUsageEmailAtPercent}% من هذه المحادثات`],
    ["بريداً واحداً عند 100%", `بريداً واحداً عند ${numbers.trialUsageEmailAtPercent}%`],
    ["رسالة واحدة عند 100%", `رسالة واحدة عند ${numbers.trialUsageEmailAtPercent}%`],
    ["at 80% and at 100%", `at ${numbers.usageEmailAtPercent[0]}% and at ${numbers.usageEmailAtPercent[1]}%`],
    ["80% و100%", `${numbers.usageEmailAtPercent[0]}% و${numbers.usageEmailAtPercent[1]}%`],
    ["Up to 5 agents, 1 number and 100 conversations", `Up to ${numbers.trial.agents} agents, ${numbers.trial.numbers} number and ${numbers.trial.conversations} conversations`],
    ["Both trials include 1 number and 100 conversations", `Both trials include ${numbers.trial.numbers} number and ${numbers.trial.conversations} conversations`],
    ["1 number and 100 conversations", `${numbers.trial.numbers} number and ${numbers.trial.conversations} conversations`],
    ["the 100-conversation cap", `the ${numbers.trial.conversations}-conversation cap`],
    ["standard trials allow 5 agents", `standard trials allow ${numbers.trial.agents} agents`],
    ["The 100 is a soft cap", `The ${numbers.trial.conversations} is a soft cap`],
    ["ورقم واحد و100 محادثة", `ورقم واحد و${numbers.trial.conversations} محادثة`],
    ["والقياسية 5 وكلاء", `والقياسية ${numbers.trial.agents} وكلاء`],
    ["حد الـ100", `حد الـ${numbers.trial.conversations}`],
    ["pay 10, get 12", `pay ${numbers.annual.payMonths}, get ${numbers.annual.receiveMonths}`],
    ["10 months and get 12", `${numbers.annual.payMonths} months and get ${numbers.annual.receiveMonths}`],
    ["10 months paid for 12", `${numbers.annual.payMonths} months paid for ${numbers.annual.receiveMonths}`],
    ["10 months for 12", `${numbers.annual.payMonths} months for ${numbers.annual.receiveMonths}`],
    ["12 شهراً بسعر 10", `${numbers.annual.receiveMonths} شهراً بسعر ${numbers.annual.payMonths}`],
    ["10 أشهر مقابل 12", `${numbers.annual.payMonths} أشهر مقابل ${numbers.annual.receiveMonths}`],
    ["لـ14 يوماً", `لـ${trial} يوماً`],
    ["اليوم 14 (أو 30)", `اليوم ${trial} (أو ${foundingDays})`],
    ["retained for 30 days", `retained for ${numbers.hosting.backupRetentionDays} days`],
    ["وتُحفظ 30 يوماً", `وتُحفظ ${numbers.hosting.backupRetentionDays} يوماً`],
    ["ويُحتفظ بها 30 يوماً", `ويُحتفظ بها ${numbers.hosting.backupRetentionDays} يوماً`],
    ["Cloudflare R2", numbers.hosting.knowledgeVendor],
    ["Contabo", numbers.hosting.primaryVendor],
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

function arAgentCount(count: number): string {
  return count >= 3 && count <= 10 ? `${count} وكلاء` : `${count} وكيلاً`;
}

function teaserNumbers(locale: SiteLocale, count: number, upTo: boolean): string {
  if (locale === "ar") {
    if (count === 1 && !upTo) return "رقم واحد";
    const base = count === 1 ? "رقم واحد" : `${count} ${count >= 3 && count <= 10 ? "أرقام" : "رقماً"}`;
    return upTo ? `حتى ${base}` : base;
  }
  const base = `${count} ${count === 1 ? "number" : "numbers"}`;
  return upTo ? `up to ${base}` : base;
}

function teaserConversations(locale: SiteLocale, id: PublicPlanId, count: number | null): string {
  if (count == null) return locale === "ar" ? "حسب الاتفاق" : "custom";
  if (locale === "ar") return `${aed(count)} محادثة شهرياً`;
  if (id === "scale") return `${aed(count)} a month`;
  return `${aed(count)} conversations a month`;
}

/** Home pricing teaser. Wording matches the deck; the digits come from config. */
export function planTeaserLine(locale: SiteLocale, id: PublicPlanId, numbers: SiteNumbers = siteNumbers): string {
  const plan = numbers.plans[id];
  const agents = plan.agents == null ? (locale === "ar" ? "وكلاء بلا حد" : "Unlimited agents") : locale === "ar" ? arAgentCount(plan.agents) : `${plan.agents} agents`;
  const lines = teaserNumbers(locale, plan.numbers, id === "enterprise");
  return `${agents} · ${lines} · ${teaserConversations(locale, id, plan.conversations)}`;
}

function whatsappNumbers(locale: SiteLocale, count: number, upTo: boolean): string {
  if (locale === "ar") {
    if (count === 1) return upTo ? "حتى رقم واتساب واحد" : "رقم واتساب واحد";
    const base = `${count} ${count >= 3 && count <= 10 ? "أرقام" : "رقماً"} واتساب`;
    return upTo ? `حتى ${base}` : base;
  }
  const base = `${count} WhatsApp ${count === 1 ? "number" : "numbers"}`;
  return upTo ? `Up to ${base}` : base;
}

function limitAgents(locale: SiteLocale, count: number | null): string {
  if (count == null) return locale === "ar" ? "وكلاء بلا حد" : "Unlimited agents";
  if (locale === "ar") return count >= 3 && count <= 10 ? `حتى ${count} وكلاء` : `حتى ${count} وكيلاً`;
  return `Up to ${count} agents`;
}

function limitConversations(locale: SiteLocale, count: number | null): string {
  if (count == null) return locale === "ar" ? "عدد محادثات حسب الاتفاق" : "Conversation volume agreed with you";
  if (locale === "ar") return `${aed(count)} محادثة مع العملاء شهرياً`;
  return `${aed(count)} lead conversations a month`;
}

/** The three cap lines on a pricing card, without the shared "every feature" tail. */
export function planLimitLines(locale: SiteLocale, id: PublicPlanId, numbers: SiteNumbers = siteNumbers): string[] {
  const plan = numbers.plans[id];
  return [
    whatsappNumbers(locale, plan.numbers, id === "enterprise"),
    limitAgents(locale, plan.agents),
    limitConversations(locale, plan.conversations),
  ];
}

/** Audience line on Starter, Growth and Scale. Enterprise stays a deck label. */
export function planTeamLine(locale: SiteLocale, id: PublicPlanId, numbers: SiteNumbers = siteNumbers): string {
  const starter = numbers.plans.starter.agents ?? 0;
  const growth = numbers.plans.growth.agents ?? 0;
  if (locale === "ar") {
    if (id === "starter") return `من 1 إلى ${starter} وكلاء`;
    if (id === "growth") return `من ${starter + 1} إلى ${growth} وكيلاً`;
    if (id === "scale") return `أكثر من ${growth} وكيلاً`;
    return "مجموعات بعدة فروع";
  }
  if (id === "starter") return `1–${starter} agents`;
  if (id === "growth") return `${starter + 1}–${growth} agents`;
  if (id === "scale") return `${growth}+ agents`;
  return "Multi-branch groups";
}

export function standardTrialCaps(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const trial = numbers.trial;
  if (locale === "ar") return `${trial.agents} وكلاء، ورقم واتساب واحد، و${trial.conversations} محادثة`;
  return `${trial.agents} agents, ${trial.numbers} WhatsApp ${trial.numbers === 1 ? "number" : "numbers"} and ${trial.conversations} conversations`;
}

export function foundingTrialCaps(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const trial = numbers.foundingTrial;
  if (locale === "ar") return `دون حد لعدد الوكلاء، ورقم واتساب واحد، و${trial.conversations} محادثة`;
  return `no agent cap, ${trial.numbers} WhatsApp ${trial.numbers === 1 ? "number" : "numbers"} and ${trial.conversations} conversations`;
}

export function trialCapNote(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const trial = numbers.trial;
  const agents = Number(trial.agents);
  const lines = Number(trial.numbers);
  if (locale === "ar") {
    return `ملاحظة: تشمل التجربتان رقماً واحداً و${trial.conversations} محادثة (حد مرن: تستمر الردود). القياسية: ${agents} وكلاء. التأسيسية: وكلاء بلا حد.`;
  }
  const numberWord = lines === 1 ? "number" : "numbers";
  const agentWord = agents === 1 ? "agent" : "agents";
  return `Small print: both trials include ${lines} ${numberWord} and ${trial.conversations} conversations (a soft cap: replies continue). Standard: ${agents} ${agentWord}. Founding: no agent cap.`;
}

export function overageNote(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const paidEn = numbers.overage.paidPlansOnly ? ", on paid plans only" : "";
  const paidAr = numbers.overage.paidPlansOnly ? "، في الباقات المدفوعة فقط" : "";
  if (locale === "ar") {
    return `المحادثة ${numbers.conversation.ar}، لا نافذة 24 ساعة. والإضافية بسعر ${numbers.overage.aed} درهماً لكل ${numbers.overage.per}، تُحتسب بعد إغلاق الشهر${paidAr}.`;
  }
  return `A conversation is ${numbers.conversation.en}, not a 24-hour window. Extra ones are AED ${numbers.overage.aed} per ${numbers.overage.per}, billed after the month closes${paidEn}.`;
}

export function trialUsageNote(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const cap = numbers.trial.conversations;
  const trialAt = numbers.trialUsageEmailAtPercent;
  const [first, second] = numbers.usageEmailAtPercent;
  if (locale === "ar") {
    return `لا رسوم إضافية في التجربة: حد الـ${cap} محادثة مرن وتستمر الردود. وتُرسل للتجربة رسالة واحدة عند ${trialAt}% من الحد المرن. أما الباقات المدفوعة فيصلها بريد عند ${first}% و${second}%.`;
  }
  return `Trials have no overage: the ${cap}-conversation cap is soft, so replies continue. A trial is emailed once, at ${trialAt}% of the soft cap. Paid plans are emailed at ${first}% and at ${second}%.`;
}

export function guaranteeSentence(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const minutes = numbers.guaranteeMinutes;
  if (locale === "ar") return `وسيط أول رد أقل من ${minutes} دقائق في شهر تقويمي، أو تُعاد رسوم ذلك الشهر`;
  return `median first reply under ${minutes} minutes in a calendar month, or that month's fee back`;
}

export function backupLine(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const days = numbers.hosting.backupRetentionDays;
  if (locale === "ar") {
    const unit = days >= 3 && days <= 10 ? "أيام" : "يوماً";
    return `تُشفَّر النسخ الاحتياطية اليومية وتُنسخ خارج الخادم إلى تخزين في الاتحاد الأوروبي، وتُحفظ ${days} ${unit}، ونختبر استعادتها.`;
  }
  return `Daily backups are encrypted and copied off-site to EU storage, retained for ${days} days; restores are tested.`;
}

export function hostingLine(locale: SiteLocale, which: "primary" | "knowledge", numbers: SiteNumbers = siteNumbers): string {
  const { primaryVendor, knowledgeVendor } = numbers.hosting;
  if (locale === "ar") {
    if (which === "primary") return `يعمل التطبيق وقاعدة البيانات والسجلات والنسخ الاحتياطية على خوادم ${primaryVendor} في الاتحاد الأوروبي، خلف Cloudflare.`;
    return `ملفات المعرفة التي ترفعونها، كالعقارات، ونسخنا الاحتياطية المشفّرة محفوظة على ${knowledgeVendor} في الاتحاد الأوروبي.`;
  }
  if (which === "primary") return `The app, database, logs and backups run on ${primaryVendor} servers in the EU, behind Cloudflare.`;
  return `Knowledge files you upload, such as listings and FAQs, and our encrypted backup copies are stored on ${knowledgeVendor} in the EU.`;
}

export function foundingBar(locale: SiteLocale, numbers: SiteNumbers = siteNumbers): string {
  const days = numbers.foundingTrialDays;
  const total = numbers.founding.total;
  const date = numbers.founding.endsLabel[locale];
  if (locale === "ar") return `تجربة ${days} يوماً دون بطاقة* لأول ${total} وكالات أو حتى ${date}، أيهما أسبق`;
  return `${days}-day trial, no card*: first ${total} brokerages or until ${date}, whichever comes first`;
}

export function foundingPlaces(locale: SiteLocale, spotsLeft: number, numbers: SiteNumbers = siteNumbers): string {
  const total = numbers.founding.total;
  if (locale === "ar") return `بقي ${spotsLeft} من ${total}`;
  return `${spotsLeft} of ${total} left`;
}
