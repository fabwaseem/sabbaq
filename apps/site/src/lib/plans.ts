import type { Locale } from "./config";
import { slot } from "./deck";
import { aed, siteNumbers, standardTrialCaps, usd, withNumbers } from "./site-numbers";

/** Public prices in USD, excluding VAT. These are the amounts Paddle charges. */
function priceOf(amount: number) {
  return { price: String(amount), display: aed(amount) };
}

function yearlyList(locale: "en" | "ar"): string {
  const months = siteNumbers.annual.payMonths;
  const amounts = [siteNumbers.plans.starter.price, siteNumbers.plans.growth.price, siteNumbers.plans.scale.price].map(
    (price) => usd(price * months),
  );
  if (locale === "ar") return amounts.map((amount) => n(amount)).join(" و");
  return `${amounts[0]}, ${amounts[1]} and ${amounts[2]}`;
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
  description: slot("en", "pricing.seo.meta"),
  h1: "Pricing",
  sub: "A lead desk for your brokerage, priced per office. Growth is the plan most brokerages start on.",
  currency: "Prices are in US dollars and exclude 5% VAT. You pay all bank transfer fees, so we receive the full amount.",
  home: "Home",
  popular: "Most popular",
  per: "a month",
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
    `A ${siteNumbers.trialDays}-day trial on every plan`,
    "Your WhatsApp number stays in your Meta account",
  ],
  trialH: `How the ${siteNumbers.trialDays}-day trial works`,
  trialLede: "Every plan includes the same 7-day trial. Subscribe and add a card. Nothing is charged for 7 days.",
  trial: [
    "The assistant drafts every reply. Nothing reaches the buyer until an agent approves it.",
    "Starter, Growth, Scale and Enterprise all include the same 7 days.",
    `It runs on your own WhatsApp Business account, with Meta’s payment method on file. The trial is ${standardTrialCaps("en")}. Soft cap: replies continue, no overage.`,
    `The trial is ${siteNumbers.trialDays} days on every plan. It starts when you subscribe and add a card. Nothing is charged for 7 days. Then the plan you chose is billed, unless you cancel first.`,
  ],
  metaH: "Meta fees are billed separately",
  meta: [
    "WhatsApp fees are billed by Meta to your brokerage’s own account, at cost, with no markup from Sabbaq.",
    "Since 1 October 2026, a service reply to a UAE number is about $0.0157. Each number includes 1,000 free service messages a month. After that, a lead conversation is roughly $0.13.",
  ],
  metaLink: "Meta’s WhatsApp pricing",
  setupH: "Setup and extras",
  setupLede: "Standard setup is free on every plan.",
  setup: [
    `Free: connecting the WhatsApp Business number, importing listings from a CSV, FAQs, routing rules, Arabic and English prompt tuning, and the ${siteNumbers.trialDays}-day trial.`,
    `A custom CRM integration is ${usd(siteNumbers.crmUsd)}, once, set up on request. Leads can be sent to any system by webhook today.`,
    `Each extra number migration is ${usd(siteNumbers.extraNumber)}. ${soonEn}`,
    "Bespoke flows are quoted.",
  ],
  annualH: "Annual billing",
  annual: `Pay for ${siteNumbers.annual.payMonths} months and get ${siteNumbers.annual.receiveMonths}, about 17% off (${yearlyList("en")} a year).`,
  overageH: "Extra conversations",
  overage: `A lead conversation is one unique lead who messages you in a calendar month. Extra conversations are ${usd(siteNumbers.overage.usd)} per ${siteNumbers.overage.per}, or you can move to the next plan.`,
  guaranteeH: `The ${siteNumbers.guaranteeMinutes}-minute guarantee`,
  guarantee: `If the median first reply on leads we handle in your first paid month isn’t under ${siteNumbers.guaranteeMinutes} minutes, that month is refunded. It covers reply time, not sales. Once you are live, Sabbaq typically replies in about 1–2 seconds.`,
  foundingH: "7-day trial",
  founding: `Every plan includes a ${siteNumbers.trialDays}-day trial. Subscribe and add a card. Nothing is charged for 7 days, then the plan you chose is billed unless you cancel.`,
  faqH: "Pricing questions",
  faq: [
    {
      q: "Do the prices include WhatsApp fees?",
      a: "No. Plans exclude 5% VAT and Meta’s WhatsApp fees. Meta bills your brokerage directly, with no markup. After 1,000 free service messages on a number each month, a reply to a UAE number is about $0.0157, roughly $0.13 for a lead conversation.",
    },
    {
      q: "What counts as a conversation?",
      a: "One unique lead who messages you in a calendar month.",
    },
    {
      q: "What happens if we go over the limit?",
      a: `Extra conversations are ${usd(siteNumbers.overage.usd)} per ${siteNumbers.overage.per}. You can also move to the next plan.`,
    },
    {
      q: "Do we keep our WhatsApp number?",
      a: "Yes. The number stays in your Meta account, and the lead data stays yours. You can export it.",
    },
    {
      q: "Is there a lock-in?",
      a: `Monthly plans are billed month to month. Annual billing is ${siteNumbers.annual.payMonths} months paid for ${siteNumbers.annual.receiveMonths}. Setup is free.`,
    },
    {
      q: "Does Sabbaq sync with our CRM?",
      a: `Leads can be sent to any system by webhook today. A custom CRM integration is ${usd(siteNumbers.crmUsd)} once, on every plan.`,
    },
  ],
  ctaH: "Start on your own leads.",
  ctaSub: `A ${siteNumbers.trialDays}-day trial on every plan. Add a card when you subscribe. Nothing is charged for 7 days. Setup is free.`,
  trialCta: `Start ${siteNumbers.trialDays}-day trial`,
  demoCta: "Book a 15-min demo",
};

const ar: PricingCopy = {
  title: "الأسعار لوكالات العقارات في دبي | سبّاق",
  description: slot("ar", "pricing.seo.meta"),
  h1: "الأسعار",
  sub: "مكتب استقبال لوكالتكم، والسعر للوكالة لا للوكيل. باقة النمو هي التي تبدأ بها أغلب الوكالات.",
  currency: `الأسعار بالدولار الأمريكي ولا تشمل ضريبة القيمة المضافة ${n("5%")}. تتحمّلون جميع رسوم التحويل البنكي، لنستلم المبلغ كاملاً.`,
  home: "الرئيسية",
  popular: "الأكثر طلباً",
  per: "شهرياً",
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
    `تجربة ${n(String(siteNumbers.trialDays))} أيام في كل باقة`,
    "يبقى رقم واتساب في حسابكم لدى Meta",
  ],
  trialH: `كيف تعمل تجربة الـ ${n(String(siteNumbers.trialDays))} أيام`,
  trialLede: "كل باقة تشمل التجربة نفسها لمدة 7 أيام. اشتركوا وأضيفوا بطاقة. لا يُخصم شيء لمدة 7 أيام.",
  trial: [
    "يكتب المساعد كل رد، ولا يصل شيء إلى المشتري حتى يعتمده وكيل.",
    "الأساسية والنمو والتوسّع والمؤسسات تشمل الأيام السبعة نفسها.",
    `تعمل على حساب واتساب للأعمال الخاص بكم، مع وسيلة دفع Meta محفوظة. التجربة: ${standardTrialCaps("ar")}. حد مرن: يستمر الرد، ولا رسوم إضافية.`,
    `التجربة ${n(String(siteNumbers.trialDays))} أيام في كل باقة. تبدأ عند الاشتراك وإضافة بطاقة. لا يُخصم شيء لمدة 7 أيام، ثم تُفوتر الباقة التي اخترتموها ما لم تلغوا قبل ذلك.`,
  ],
  metaH: "رسوم Meta تُفوتر على حدة",
  meta: [
    "رسوم واتساب تفوترها Meta على حساب الوكالة مباشرة، بسعر التكلفة، ومن دون هامش من سبّاق.",
    `منذ ${n("1")} أكتوبر ${n("2026")}، رد الخدمة إلى رقم إماراتي نحو ${n("$0.0157")}. يشمل كل رقم ${n("1,000")} رسالة خدمة مجانية في الشهر. بعد ذلك، محادثة العميل نحو ${n("$0.13")}.`,
  ],
  metaLink: `تسعير واتساب من ${n("Meta")}`,
  setupH: "الإعداد والإضافات",
  setupLede: "الإعداد القياسي مجاني في كل باقة.",
  setup: [
    `مجاناً: ربط رقم واتساب للأعمال، واستيراد العقارات من ${n("CSV")}، والأسئلة الشائعة، وقواعد التوجيه، وضبط الرد بالعربية والإنجليزية، وتجربة ${n(String(siteNumbers.trialDays))} أيام.`,
    `ربط مخصص مع نظام العملاء ${n(usd(siteNumbers.crmUsd))}، مرة واحدة، يُجهَّز عند الطلب. ويمكن إرسال العملاء إلى أي نظام عبر ${n("webhook")} اليوم.`,
    `نقل كل رقم إضافي ${n(usd(siteNumbers.extraNumber))}. ${soonAr}`,
    "مسارات العمل الخاصة تُسعَّر على حدة.",
  ],
  annualH: "الدفع السنوي",
  annual: `ادفعوا ${n(String(siteNumbers.annual.payMonths))} أشهر واحصلوا على ${n(String(siteNumbers.annual.receiveMonths))}، أي خصم نحو ${n("17%")} (${yearlyList("ar")} سنوياً).`,
  overageH: "محادثات إضافية",
  overage: `محادثة العميل هي عميل واحد يراسلكم خلال شهر تقويمي. المحادثات الإضافية ${n(usd(siteNumbers.overage.usd))} لكل ${n(String(siteNumbers.overage.per))}، أو يمكنكم الانتقال إلى الباقة التالية.`,
  guaranteeH: "ضمان الدقائق الخمس",
  guarantee: `إذا لم يكن وسيط أول رد على العملاء الذين نتولاهم في أول شهر مدفوع أقل من ${n(String(siteNumbers.guaranteeMinutes))} دقائق، نعيد رسوم ذلك الشهر. الضمان لزمن الرد، لا للمبيعات. بعد التشغيل، يرد سبّاق عادةً خلال ثانية إلى ثانيتين تقريباً.`,
  foundingH: "تجربة 7 أيام",
  founding: `كل باقة تشمل تجربة ${n(String(siteNumbers.trialDays))} أيام. اشتركوا وأضيفوا بطاقة. لا يُخصم شيء لمدة 7 أيام، ثم تُفوتر الباقة ما لم تلغوا.`,
  faqH: "أسئلة عن الأسعار",
  faq: [
    {
      q: "هل تشمل الأسعار رسوم واتساب؟",
      a: `لا. الباقات لا تشمل ضريبة ${n("5%")} ولا رسوم واتساب من Meta. تفوتر Meta الوكالة مباشرة ومن دون هامش. بعد ${n("1,000")} رسالة خدمة مجانية لكل رقم في الشهر، الرد إلى رقم إماراتي نحو ${n("$0.0157")}، أي نحو ${n("$0.13")} لمحادثة العميل.`,
    },
    {
      q: "ما الذي يُحسب محادثة؟",
      a: "عميل واحد يراسلكم خلال شهر تقويمي.",
    },
    {
      q: "ماذا لو تجاوزنا الحد؟",
      a: `المحادثات الإضافية ${n(usd(siteNumbers.overage.usd))} لكل ${n(String(siteNumbers.overage.per))}. ويمكنكم الانتقال إلى الباقة التالية.`,
    },
    {
      q: "هل نحتفظ برقم واتساب؟",
      a: "نعم. يبقى الرقم في حسابكم لدى Meta، وتبقى بيانات العملاء لكم. ويمكنكم تصديرها.",
    },
    {
      q: "هل هناك التزام طويل؟",
      a: `الباقات الشهرية تُفوتر شهراً بشهر. والدفع السنوي هو ${n(String(siteNumbers.annual.payMonths))} أشهر مدفوعة مقابل ${n(String(siteNumbers.annual.receiveMonths))}. والإعداد مجاني.`,
    },
    {
      q: "هل يتزامن سبّاق مع نظام العملاء؟",
      a: `يمكن إرسال العملاء إلى أي نظام عبر ${n("webhook")} اليوم. الربط المخصص بنظام CRM بسعر ${n(usd(siteNumbers.crmUsd))} لمرة واحدة في كل الباقات.`,
    },
  ],
  ctaH: "ابدأوا على عملائكم.",
  ctaSub: `تجربة ${n(String(siteNumbers.trialDays))} أيام في كل باقة. أضيفوا بطاقة عند الاشتراك. لا يُخصم شيء لمدة 7 أيام. والإعداد مجاني.`,
  trialCta: `ابدأوا تجربة ${n(String(siteNumbers.trialDays))} أيام`,
  demoCta: `احجزوا عرضاً توضيحياً (${n("15")} دقيقة)`,
};

export function pricingCopy(locale: Locale): PricingCopy {
  return withNumbers(locale === "ar" ? ar : en);
}

export function planSchemaName(locale: Locale, id: keyof typeof PLAN_PRICE): string {
  return pricingCopy(locale).plans.find((plan) => plan.id === id)!.name;
}
