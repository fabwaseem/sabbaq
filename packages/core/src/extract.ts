import { normalize } from "./language";
import type { Area, Financing, Intent, Purpose, Qualification, Timeline } from "./types";
import { AREAS } from "./types";

export interface Extraction {
  intent: Intent | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  area: Area | null;
  bedrooms: number | null;
  timeline: Timeline | null;
  financing: Financing | null;
  purpose: Purpose | null;
  any: boolean;
}

export function extractFromText(text: string): Extraction {
  const n = normalize(text);
  const intent = extractIntent(n);
  const budget = extractBudget(n);
  const area = extractArea(n);
  const bedrooms = extractBedrooms(n);
  const timeline = extractTimeline(n);
  const financing = extractFinancing(n);
  const purpose = extractPurpose(n);
  const extraction: Extraction = {
    intent,
    budgetMinAed: budget?.min ?? null,
    budgetMaxAed: budget?.max ?? null,
    area,
    bedrooms,
    timeline,
    financing,
    purpose,
    any: false,
  };
  extraction.any = Boolean(
    intent ||
      budget ||
      area ||
      bedrooms != null ||
      timeline ||
      financing ||
      purpose,
  );
  return extraction;
}

export function extractionPatch(extraction: Extraction): Partial<Qualification> {
  return {
    intent: extraction.intent,
    budgetMinAed: extraction.budgetMinAed,
    budgetMaxAed: extraction.budgetMaxAed,
    area: extraction.area,
    bedrooms: extraction.bedrooms,
    timeline: extraction.timeline,
    financing: extraction.financing,
    purpose: extraction.purpose,
  };
}

function extractIntent(n: string): Intent | null {
  const buy =
    /\b(buy|buying|purchase|purchasing)\b/.test(n) ||
    /(شراء|للبيع|اشتري|نشتري|تمليك)/.test(n);
  const rent =
    /\b(rent|renting|lease|leasing)\b/.test(n) ||
    /(ايجار|استاجر|استئجار)/.test(n);
  if (buy && !rent) return "buy";
  if (rent && !buy) return "rent";
  return null;
}

function extractArea(n: string): Area | null {
  const rules: Array<[Area, RegExp]> = [
    ["JVC", /\bjvc\b|jumeirah village|قريه جميرا|جميرا فيلدج/],
    ["Dubai Marina", /dubai marina|\bmarina\b|دبي مارينا|مارينا/],
    ["Downtown", /downtown|down town|وسط المدينه|داون تاون|برج خليفه/],
    ["Business Bay", /business bay|الخليج التجاري|بزنس باي/],
    ["Dubai Hills", /dubai hills|دبي هيلز/],
  ];
  const hits = rules.filter(([, re]) => re.test(n)).map(([area]) => area);
  if (hits.length === 1) return hits[0];
  return null;
}

function extractBedrooms(n: string): number | null {
  if (/studio|استوديو/.test(n)) return 0;
  if (/غرفتين|غرفتان/.test(n)) return 2;
  if (/ثلاث غرف|٣ غرف|3 غرف/.test(n)) return 3;
  if (/اربع غرف|أربع غرف|4 غرف/.test(n)) return 4;
  if (/غرفه واحده|غرفة واحدة/.test(n)) return 1;
  const digit = n.match(/(\d)\s*[- ]?(bed|br|bhk|bedroom)/);
  if (digit) return Number(digit[1]);
  const arabicCount = n.match(/(\d)\s*غرف/);
  if (arabicCount) return Number(arabicCount[1]);
  if (/\bstudio\b/.test(n)) return 0;
  return null;
}

function extractTimeline(n: string): Timeline | null {
  if (
    /(this month|asap|immediately|right away|urgent|هذا الشهر|فورا|باقرب وقت|خلال الشهر)/.test(
      n,
    )
  ) {
    return "this_month";
  }
  if (/(just looking|just browsing|browsing|not in a rush|لاحق|بس اشوف|استطلاع)/.test(n)) {
    return "browsing";
  }
  if (/(3\s*[-–to]{1,3}\s*6|6 months|half a year|سته اشهر|٦ اشهر|نصف سنه)/.test(n)) {
    return "3_6_months";
  }
  if (/(1\s*[-–to]{1,3}\s*3|within 3 months|three months|ثلاث اشهر|٣ اشهر|كم شهر)/.test(n)) {
    return "1_3_months";
  }
  return null;
}

function extractFinancing(n: string): Financing | null {
  const cash = /(\bcash\b|كاش|نقدا|نقد)/.test(n);
  const mortgage = /(\bmortgage\b|تمويل|قرض|رهن)/.test(n);
  if (cash && !mortgage) return "cash";
  if (mortgage && !cash) return "mortgage";
  return null;
}

function extractPurpose(n: string): Purpose | null {
  const live = /(\blive\b|\bliving\b|own use|end user|to live|للسكن|اسكن|سكني)/.test(n);
  const invest = /(\binvest|\binvestment\b|\binvestor\b|استثمار)/.test(n);
  if (live && !invest) return "live";
  if (invest && !live) return "invest";
  return null;
}

function extractBudget(n: string): { min: number; max: number | null } | null {
  let amount: number | null = null;
  if (/مليونين/.test(n)) amount = 2_000_000;
  else if (/مليون و ?نص|مليون و ?نصف/.test(n)) amount = 1_500_000;
  else if (/نص مليون|نصف مليون/.test(n)) amount = 500_000;
  else if (/ثلاث ملايين/.test(n)) amount = 3_000_000;

  const million = n.match(/(\d+(?:\.\d+)?)\s*(m|million|mn|مليون)\b/);
  if (amount == null && million) amount = Math.round(Number(million[1]) * 1_000_000);

  const thousands = n.match(/(\d+(?:\.\d+)?)\s*(k|الف)\b/);
  if (amount == null && thousands) amount = Math.round(Number(thousands[1]) * 1_000);

  const plain = n.match(/\b(\d{5,9})\b/);
  if (amount == null && plain) amount = Number(plain[1]);

  if (amount == null || !Number.isFinite(amount) || amount <= 0) return null;

  const under = /(under|below|less than|up to|max|اقل من|تحت|بحد اقصى)/.test(n);
  const around = /(around|about|approx|roughly|حوالي|حول|تقريبا|نص)/.test(n);
  if (under) return { min: 0, max: amount };
  if (around || /مليون و ?نص|مليون و ?نصف/.test(n)) {
    return { min: Math.round(amount * 0.9), max: Math.round(amount * 1.1) };
  }
  return { min: Math.round(amount * 0.9), max: amount };
}

export function hasPropertySignal(text: string): boolean {
  const n = normalize(text);
  if (
    /\b(property|apartment|flat|villa|townhouse|bedroom|bedrooms|studio|listing|viewing|mortgage|buy|rent|budget|aed|sqft|price|available|agent)\b/.test(
      n,
    )
  ) {
    return true;
  }
  if (/(شقه|فيلا|ايجار|شراء|ميزاني|معاين|غرفه|عقار|كاش|تمويل|سرير)/.test(n)) return true;
  return AREAS.some((area) => extractArea(n) === area) || extractArea(n) != null;
}

export function isGreeting(text: string): boolean {
  const n = normalize(text);
  return /^(hi|hello|hey|salam|salaam|good morning|good evening|السلام عليكم|السلام|مرحبا|اهلا|هلا|صباح الخير|مساء الخير)[!. ]*$/.test(
    n,
  );
}

export function isIdentityQuestion(text: string): boolean {
  const n = normalize(text);
  return (
    /\b(who are you|what are you|are you (a )?(bot|ai|human|real)|your name)\b/.test(n) ||
    /(من انت|هل انت|هل انتي|انت بوت|انت ذكاء|وش اسمك|ما اسمك)/.test(n)
  );
}

export function isLostIntent(text: string): boolean {
  const n = normalize(text);
  return (
    /\b(not interested|stop messaging|unsubscribe|no thanks)\b/.test(n) ||
    /(مو مهتم|لا اريد|الغاء|اوقف الرسائل)/.test(n)
  );
}
