import type { Locale } from "./config";
import { aed, foundingScope, foundingTrialCaps, siteNumbers, standardTrialCaps, usdFromAed, withNumbers } from "./site-numbers";

/** Public prices. AED figures exclude VAT. USD is the peg in siteNumbers, rounded. */
function priceOf(amount: number) {
  return { price: String(amount), display: aed(amount), usd: usdFromAed(amount) };
}

export const PLAN_PRICE = {
  starter: priceOf(siteNumbers.plans.starter.price),
  growth: priceOf(siteNumbers.plans.growth.price),
  scale: priceOf(siteNumbers.plans.scale.price),
  enterprise: priceOf(siteNumbers.plans.enterprise.price),
} as const;

export const META_PRICING_URL = "https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing";

const n = (value: string) => `<bdi dir="ltr">${value}</bdi>`;
const soonEn = `<span class="soon">coming soon</span>`;
const soonAr = `<span class="soon">قريباً</span>`;

export type PricingFaq = { q: string; a: string };
export type PricingPlan = {
  id: keyof typeof PLAN_PRICE;
  name: string;
  who: string;
  from: boolean;
  features: string[];
  cta: "trial" | "demo";
};

export type PricingCopy = {
  title: string;
  description: string;
  h1: string;
  sub: string;
  currency: string;
  home: string;
  plans: PricingPlan[];
  popular: string;
  per: string;
  usd: (amount: string) => string;
  includedH: string;
  includedLede: string;
  included: string[];
  trialH: string;
  trialLede: string;
  trial: string[];
  metaH: string;
  meta: string[];
  metaLink: string;
  setupH: string;
  setupLede: string;
  setup: string[];
  annualH: string;
  annual: string;
  overageH: string;
  overage: string;
  guaranteeH: string;
  guarantee: string;
  foundingH: string;
  founding: string;
  faqH: string;
  faq: PricingFaq[];
  ctaH: string;
  ctaSub: string;
  trialCta: string;
  demoCta: string;
};

const en: PricingCopy = {
  title: "Pricing for Dubai brokerages | Sabbaq",
  description: `Starter AED ${aed(siteNumbers.plans.starter.price)}, Growth AED ${aed(siteNumbers.plans.growth.price)}, Scale AED ${aed(siteNumbers.plans.scale.price)}. ${siteNumbers.trialDays}-day trial, or a founding ${siteNumbers.foundingTrialDays}-day trial (no card*). Prices exclude VAT.`,
  h1: "Pricing",
  sub: "A lead desk for your brokerage, priced per office. Growth is the plan most brokerages start on.",
  currency:
    "Prices exclude 5% VAT. Our charges are in AED. US dollar amounts are approximate at 3.6725. You pay all bank transfer fees, so we receive the full amount.",
  home: "Home",
  popular: "Most popular",
  per: "a month",
  usd: (amount) => `about $${amount}`,
  plans: [
    {
      id: "starter",
      name: "Starter",
      who: `1–${siteNumbers.plans.starter.agents} agents`,
      from: false,
      cta: "trial",
      features: [
        `${siteNumbers.plans.starter.numbers} WhatsApp number`,
        `Up to ${siteNumbers.plans.starter.agents} agents`,
        `${aed(siteNumbers.plans.starter.conversations)} lead conversations a month`,
        "Arabic and English replies, and voice notes",
        "Qualification and an SLA alarm",
      ],
    },
    {
      id: "growth",
      name: "Growth",
      who: `${(siteNumbers.plans.starter.agents ?? 0) + 1}–${siteNumbers.plans.growth.agents} agents`,
      from: false,
      cta: "trial",
      features: [
        `${siteNumbers.plans.growth.numbers} WhatsApp number`,
        `Up to ${siteNumbers.plans.growth.agents} agents`,
        `${aed(siteNumbers.plans.growth.conversations)} lead conversations a month`,
        "Routing by area, language or listing",
        "Viewing slots an agent confirms",
        "Dashboard and a multi-agent inbox",
        `Lead Leak report in the dashboard today. Self-serve ${soonEn}`,
        "Listing answers from your CSV",
      ],
    },
    {
      id: "scale",
      name: "Scale",
      who: `${siteNumbers.plans.growth.agents}+ agents, several numbers`,
      from: false,
      cta: "trial",
      features: [
        `Up to ${siteNumbers.plans.scale.numbers} WhatsApp numbers ${soonEn}`,
        "Unlimited agents",
        `${aed(siteNumbers.plans.scale.conversations ?? 0)} lead conversations a month`,
        "CRM push, set up on request. Leads can be sent to any system by webhook today.",
        `Priority support ${soonEn}`,
      ],
    },
    {
      id: "enterprise",
      name: "Enterprise",
      who: "Multi-branch groups",
      from: true,
      cta: "demo",
      features: [`Up to ${siteNumbers.plans.enterprise.numbers} numbers ${soonEn}`, "Custom integrations", "An agreed SLA"],
    },
  ],
  includedH: "Included in every plan",
  includedLede: `The same desk, on every plan. Higher plans add volume, numbers ${soonEn}, and the extras named on the card.`,
  included: [
    "Arabic and English replies, including voice notes",
    "Qualification",
    "An SLA alarm if no agent picks the lead up",
    "Free standard setup",
    `A ${siteNumbers.trialDays}-day shadow-mode trial`,
    "Your WhatsApp number stays in your Meta account",
  ],
  trialH: `How the ${siteNumbers.trialDays}-day trial works`,
  trialLede: "A free shadow-mode trial. The owner starts it by pressing Start shadow trial.",
  trial: [
    "The assistant drafts every reply. Nothing reaches the buyer until an agent approves it.",
    `You can let it reply after hours from day 8 through day ${siteNumbers.trialDays}. ${soonEn}`,
    `It runs on your own WhatsApp Business account, with Meta’s payment method on file. The standard trial is ${standardTrialCaps("en")}. Founding trial: ${foundingTrialCaps("en")}. Soft cap: replies continue, no overage.`,
    `The standard trial is ${siteNumbers.trialDays} days. Founding brokerages (${foundingScope("en")}) get ${siteNumbers.foundingTrialDays} days.`,
  ],
  metaH: "Meta fees are billed separately",
  meta: [
    "WhatsApp fees are billed by Meta to your brokerage’s own account, at cost, with no markup from Sabbaq.",
    "Since 1 October 2026, a service reply to a UAE number is about USD 0.0157 (about AED 0.0576). Each number includes 1,000 free service messages a month. After that, a lead conversation is roughly AED 0.46.",
  ],
  metaLink: "Meta’s WhatsApp pricing",
  setupH: "Setup and extras",
  setupLede: "Standard setup is free on every plan.",
  setup: [
    `Free: connecting the WhatsApp Business number, importing listings from a CSV, FAQs, routing rules, Arabic and English prompt tuning, and the ${siteNumbers.trialDays}-day shadow mode.`,
    `A custom CRM integration is AED ${aed(siteNumbers.crmAed)}, once, set up on request. Leads can be sent to any system by webhook today.`,
    `Each extra number migration is AED 500. ${soonEn}`,
    "Bespoke flows are quoted.",
  ],
  annualH: "Annual billing",
  annual: `Pay for ${siteNumbers.annual.payMonths} months and get ${siteNumbers.annual.receiveMonths}, about 17% off. Founding customers who prepay a year keep the founding price for 24 months.`,
  overageH: "Extra conversations",
  overage: `A lead conversation is one unique lead who messages you in a calendar month. Extra conversations are AED ${siteNumbers.overage.aed} per ${siteNumbers.overage.per}, or you can move to the next plan.`,
  guaranteeH: `The ${siteNumbers.guaranteeMinutes}-minute guarantee`,
  guarantee: `If the median first reply on leads we handle in your first paid month isn’t under ${siteNumbers.guaranteeMinutes} minutes, that month is refunded. It covers reply time, not sales. Once you are live, Sabbaq typically replies in about 1–2 seconds.`,
  foundingH: "Founding offer",
  founding: `For ${foundingScope("en")}: a ${siteNumbers.foundingTrialDays}-day free trial, no card*, your price locked for 12 months (24 with annual prepay) and a free custom CRM integration. Founding trial: ${foundingTrialCaps("en")} (a soft cap: replies continue, no overage). In return: a named case study with before-and-after reply times, your logo on our site, and a 20-minute feedback call each month. *No card required for Sabbaq: nothing to pay Sabbaq during the trial. Meta still bills its own WhatsApp fees to your account.`,
  faqH: "Pricing questions",
  faq: [
    {
      q: "Do the prices include WhatsApp fees?",
      a: "No. Plans exclude 5% VAT and Meta’s WhatsApp fees. Meta bills your brokerage directly, with no markup. After 1,000 free service messages on a number each month, a reply to a UAE number is about AED 0.0576, roughly AED 0.46 for a lead conversation.",
    },
    {
      q: "What counts as a conversation?",
      a: "One unique lead who messages you in a calendar month.",
    },
    {
      q: "What happens if we go over the limit?",
      a: `Extra conversations are AED ${siteNumbers.overage.aed} per ${siteNumbers.overage.per}. You can also move to the next plan.`,
    },
    {
      q: "Do we keep our WhatsApp number?",
      a: "Yes. The number stays in your Meta account, and the lead data stays yours. You can export it.",
    },
    {
      q: "Is there a lock-in?",
      a: `Monthly plans are billed month to month. Annual billing is ${siteNumbers.annual.payMonths} months paid for ${siteNumbers.annual.receiveMonths}. Founding prices stay locked for 12 months, or 24 months if you prepay a year. Setup is free.`,
    },
    {
      q: "Does Sabbaq sync with our CRM?",
      a: `Leads can be sent to any system by webhook today. A custom CRM integration is AED ${aed(siteNumbers.crmAed)} once, on every plan. ${foundingScope("en").replace(/^the/, "The")} get a free custom CRM integration.`,
    },
  ],
  ctaH: "Start on your own leads.",
  ctaSub: `A ${siteNumbers.trialDays}-day shadow-mode trial. The owner starts it by pressing Start shadow trial. Setup is free.`,
  trialCta: `Start ${siteNumbers.trialDays}-day trial`,
  demoCta: "Book a 15-min demo",
};

const ar: PricingCopy = {
  title: "الأسعار لوكالات العقارات في دبي | سبّاق",
  description: `الأساسية ${n(aed(siteNumbers.plans.starter.price))} درهماً، والنمو ${n(aed(siteNumbers.plans.growth.price))}، والتوسّع ${n(aed(siteNumbers.plans.scale.price))}. تجربة ${n(String(siteNumbers.trialDays))} يوماً، أو تجربة تأسيس ${n(String(siteNumbers.foundingTrialDays))} يوماً دون بطاقة*. الأسعار من دون الضريبة.`,
  h1: "الأسعار",
  sub: "مكتب استقبال لوكالتكم، والسعر للوكالة لا للوكيل. باقة النمو هي التي تبدأ بها أغلب الوكالات.",
  currency: `الأسعار بالدرهم الإماراتي ولا تشمل ضريبة القيمة المضافة ${n("5%")}. مبالغ الدولار تقريبية عند سعر الصرف الثابت ${n("3.6725")}. تتحمّلون جميع رسوم التحويل البنكي، لنستلم المبلغ كاملاً.`,
  home: "الرئيسية",
  popular: "الأكثر طلباً",
  per: "شهرياً",
  usd: (amount) => `نحو ${n(`$${amount}`)}`,
  plans: [
    {
      id: "starter",
      name: "الأساسية",
      who: `من وكيل إلى ${n(String(siteNumbers.plans.starter.agents))} وكلاء`,
      from: false,
      cta: "trial",
      features: [
        "رقم واتساب واحد",
        `حتى ${n(String(siteNumbers.plans.starter.agents))} وكلاء`,
        `${n(aed(siteNumbers.plans.starter.conversations))} محادثة مع العملاء شهرياً`,
        "ردود بالعربية والإنجليزية، وفهم الرسائل الصوتية",
        "تأهيل وتنبيه المهلة",
      ],
    },
    {
      id: "growth",
      name: "النمو",
      who: `من ${n(String((siteNumbers.plans.starter.agents ?? 0) + 1))} إلى ${n(String(siteNumbers.plans.growth.agents))} وكيلاً`,
      from: false,
      cta: "trial",
      features: [
        "رقم واتساب واحد",
        `حتى ${n(String(siteNumbers.plans.growth.agents))} وكيلاً`,
        `${n(aed(siteNumbers.plans.growth.conversations))} محادثة مع العملاء شهرياً`,
        "توجيه حسب المنطقة أو اللغة أو العقار",
        "مواعيد معاينة يؤكّدها الوكيل",
        "لوحة ومتابعة لأكثر من وكيل",
        `تقرير تسرب العملاء في اللوحة اليوم. والخدمة الذاتية ${soonAr}`,
        `إجابات عن العقارات من ملف ${n("CSV")}`,
      ],
    },
    {
      id: "scale",
      name: "التوسّع",
      who: `أكثر من ${n(String(siteNumbers.plans.growth.agents))} وكيلاً وعدة أرقام`,
      from: false,
      cta: "trial",
      features: [
        `حتى ${n(String(siteNumbers.plans.scale.numbers))} أرقام واتساب ${soonAr}`,
        "وكلاء بلا حد",
        `${n(aed(siteNumbers.plans.scale.conversations ?? 0))} محادثة مع العملاء شهرياً`,
        `دفع العملاء إلى نظامكم يُجهَّز عند الطلب. ويمكن إرسال العملاء إلى أي نظام عبر ${n("webhook")} اليوم.`,
        `دعم ذو أولوية ${soonAr}`,
      ],
    },
    {
      id: "enterprise",
      name: "المؤسسات",
      who: "مجموعات بعدة فروع",
      from: true,
      cta: "demo",
      features: [`حتى ${n(String(siteNumbers.plans.enterprise.numbers))} أرقام ${soonAr}`, "ربط حسب طلبكم", "اتفاق على مستوى الخدمة"],
    },
  ],
  includedH: "مشمول في كل باقة",
  includedLede: `المكتب نفسه في كل باقة. الباقات الأعلى تزيد الحجم، والأرقام ${soonAr}، وما هو مذكور على البطاقة.`,
  included: [
    "ردود بالعربية والإنجليزية، بما فيها الرسائل الصوتية",
    "تأهيل العميل",
    "تنبيه المهلة إذا لم يستلم وكيل العميل",
    "إعداد قياسي مجاني",
    `تجربة وضع الظل لمدة ${n(String(siteNumbers.trialDays))} يوماً`,
    "يبقى رقم واتساب في حسابكم لدى Meta",
  ],
  trialH: `كيف تعمل تجربة الـ ${n(String(siteNumbers.trialDays))} يوماً`,
  trialLede: "تجربة مجانية في وضع الظل. يبدأها المالك بالضغط على «ابدأ الفترة التجريبية».",
  trial: [
    "يكتب المساعد كل رد، ولا يصل شيء إلى المشتري حتى يعتمده وكيل.",
    `من اليوم ${n("8")} إلى اليوم ${n(String(siteNumbers.trialDays))} يمكنكم السماح له بالرد خارج ساعات العمل. ${soonAr}`,
    `تعمل على حساب واتساب للأعمال الخاص بكم، مع وسيلة دفع Meta محفوظة. التجربة القياسية ${standardTrialCaps("ar")}. تجربة التأسيس: ${foundingTrialCaps("ar")}. حد مرن: يستمر الرد، ولا رسوم إضافية.`,
    `التجربة المعتادة ${n(String(siteNumbers.trialDays))} يوماً. والوكالات المؤسِّسة (${n(String(siteNumbers.founding.total))} وكالات أو حتى ${siteNumbers.founding.endsLabel.ar}، أيهما أسبق) تحصل على ${n(String(siteNumbers.foundingTrialDays))} يوماً.`,
  ],
  metaH: "رسوم Meta تُفوتر على حدة",
  meta: [
    "رسوم واتساب تفوترها Meta على حساب الوكالة مباشرة، بسعر التكلفة، ومن دون هامش من سبّاق.",
    `منذ ${n("1")} أكتوبر ${n("2026")}، رد الخدمة إلى رقم إماراتي نحو ${n("0.0157")} دولار (نحو ${n("0.0576")} درهم). يشمل كل رقم ${n("1,000")} رسالة خدمة مجانية في الشهر. بعد ذلك، محادثة العميل نحو ${n("0.46")} درهم.`,
  ],
  metaLink: `تسعير واتساب من ${n("Meta")}`,
  setupH: "الإعداد والإضافات",
  setupLede: "الإعداد القياسي مجاني في كل باقة.",
  setup: [
    `مجاناً: ربط رقم واتساب للأعمال، واستيراد العقارات من ${n("CSV")}، والأسئلة الشائعة، وقواعد التوجيه، وضبط الرد بالعربية والإنجليزية، وتجربة الظل لمدة ${n(String(siteNumbers.trialDays))} يوماً.`,
    `ربط مخصص مع نظام العملاء ${n(aed(siteNumbers.crmAed))} درهم، مرة واحدة، يُجهَّز عند الطلب. ويمكن إرسال العملاء إلى أي نظام عبر ${n("webhook")} اليوم.`,
    `نقل كل رقم إضافي ${n("500")} درهم. ${soonAr}`,
    "مسارات العمل الخاصة تُسعَّر على حدة.",
  ],
  annualH: "الدفع السنوي",
  annual: `ادفعوا ${n(String(siteNumbers.annual.payMonths))} أشهر واحصلوا على ${n(String(siteNumbers.annual.receiveMonths))}، أي خصم نحو ${n("17%")}. من يدفع سنة مقدماً من عملاء التأسيس يثبت سعر التأسيس لمدة ${n("24")} شهراً.`,
  overageH: "محادثات إضافية",
  overage: `محادثة العميل هي عميل واحد يراسلكم خلال شهر تقويمي. المحادثات الإضافية ${n(String(siteNumbers.overage.aed))} درهماً لكل ${n(String(siteNumbers.overage.per))}، أو يمكنكم الانتقال إلى الباقة التالية.`,
  guaranteeH: "ضمان الدقائق الخمس",
  guarantee: `إذا لم يكن وسيط أول رد على العملاء الذين نتولاهم في أول شهر مدفوع أقل من ${n(String(siteNumbers.guaranteeMinutes))} دقائق، نعيد رسوم ذلك الشهر. الضمان لزمن الرد، لا للمبيعات. بعد التشغيل، يرد سبّاق عادةً خلال ثانية إلى ثانيتين تقريباً.`,
  foundingH: "عرض التأسيس",
  founding: `لأول ${n(String(siteNumbers.founding.total))} وكالات أو حتى ${siteNumbers.founding.endsLabel.ar}، أيهما أسبق: تجربة مجانية ${n(String(siteNumbers.foundingTrialDays))} يوماً دون بطاقة*، وسعر ثابت ${n("12")} شهراً (${n("24")} شهراً مع الدفع السنوي المسبق)، وربط CRM مخصص مجاناً. تجربة التأسيس: ${foundingTrialCaps("ar")} (حد مرن: يستمر الرد، ولا رسوم إضافية). وفي المقابل: دراسة حالة باسمكم بأزمنة الرد قبل وبعد، وشعاركم على موقعنا، ومكالمة ملاحظات لمدة ${n("20")} دقيقة كل شهر. *دون بطاقة لسبّاق: لا تدفعون لسبّاق شيئاً خلال التجربة، وتبقى رسوم رسائل واتساب تُحتسب على حسابكم لدى Meta.`,
  faqH: "أسئلة عن الأسعار",
  faq: [
    {
      q: "هل تشمل الأسعار رسوم واتساب؟",
      a: `لا. الباقات لا تشمل ضريبة ${n("5%")} ولا رسوم واتساب من Meta. تفوتر Meta الوكالة مباشرة ومن دون هامش. بعد ${n("1,000")} رسالة خدمة مجانية لكل رقم في الشهر، الرد إلى رقم إماراتي نحو ${n("0.0576")} درهم، أي نحو ${n("0.46")} درهم لمحادثة العميل.`,
    },
    {
      q: "ما الذي يُحسب محادثة؟",
      a: "عميل واحد يراسلكم خلال شهر تقويمي.",
    },
    {
      q: "ماذا لو تجاوزنا الحد؟",
      a: `المحادثات الإضافية ${n(String(siteNumbers.overage.aed))} درهماً لكل ${n(String(siteNumbers.overage.per))}. ويمكنكم الانتقال إلى الباقة التالية.`,
    },
    {
      q: "هل نحتفظ برقم واتساب؟",
      a: "نعم. يبقى الرقم في حسابكم لدى Meta، وتبقى بيانات العملاء لكم. ويمكنكم تصديرها.",
    },
    {
      q: "هل هناك التزام طويل؟",
      a: `الباقات الشهرية تُفوتر شهراً بشهر. والدفع السنوي هو ${n(String(siteNumbers.annual.payMonths))} أشهر مدفوعة مقابل ${n(String(siteNumbers.annual.receiveMonths))}. سعر التأسيس يثبت ${n("12")} شهراً، أو ${n("24")} شهراً إذا دفعتم السنة مقدماً. والإعداد مجاني.`,
    },
    {
      q: "هل يتزامن سبّاق مع نظام العملاء؟",
      a: `يمكن إرسال العملاء إلى أي نظام عبر ${n("webhook")} اليوم. الربط المخصص بنظام CRM بسعر ${n(aed(siteNumbers.crmAed))} درهم لمرة واحدة في كل الباقات. وأول ${n(String(siteNumbers.founding.total))} وكالات أو حتى ${siteNumbers.founding.endsLabel.ar}، أيهما أسبق، لها ربط CRM مخصص مجاناً.`,
    },
  ],
  ctaH: "ابدأوا على عملائكم.",
  ctaSub: `تجربة وضع الظل لمدة ${n(String(siteNumbers.trialDays))} يوماً. يبدأها المالك بالضغط على «ابدأ الفترة التجريبية». والإعداد مجاني.`,
  trialCta: `ابدأوا تجربة ${n(String(siteNumbers.trialDays))} يوماً`,
  demoCta: `احجزوا عرضاً توضيحياً (${n("15")} دقيقة)`,
};

export function pricingCopy(locale: Locale): PricingCopy {
  return withNumbers(locale === "ar" ? ar : en);
}

export function planSchemaName(locale: Locale, id: keyof typeof PLAN_PRICE): string {
  return pricingCopy(locale).plans.find((plan) => plan.id === id)!.name;
}
