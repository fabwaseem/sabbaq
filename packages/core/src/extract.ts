import { normalize } from "./language";
import { spokenPointBudget, spokenRangeBudget } from "./qualification";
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

interface MoneyTok {
  kind: "num" | "frac" | "scale" | "dual";
  v: number;
  scaled?: boolean;
}

const MONEY_WORDS: Record<string, MoneyTok> = {
  نص: { kind: "frac", v: 0.5 },
  نصف: { kind: "frac", v: 0.5 },
  ربع: { kind: "frac", v: 0.25 },
  ثلث: { kind: "frac", v: 1 / 3 },
  half: { kind: "frac", v: 0.5 },
  quarter: { kind: "frac", v: 0.25 },
  مليونين: { kind: "dual", v: 2_000_000 },
  الفين: { kind: "dual", v: 2_000 },
  ميتين: { kind: "dual", v: 200 },
  مايتين: { kind: "dual", v: 200 },
  ملايين: { kind: "scale", v: 1_000_000 },
  مليون: { kind: "scale", v: 1_000_000 },
  million: { kind: "scale", v: 1_000_000 },
  mn: { kind: "scale", v: 1_000_000 },
  m: { kind: "scale", v: 1_000_000 },
  الاف: { kind: "scale", v: 1_000 },
  الف: { kind: "scale", v: 1_000 },
  thousand: { kind: "scale", v: 1_000 },
  k: { kind: "scale", v: 1_000 },
  ميه: { kind: "scale", v: 100 },
  مايه: { kind: "scale", v: 100 },
  مئه: { kind: "scale", v: 100 },
  hundred: { kind: "scale", v: 100 },
  واحد: { kind: "num", v: 1 },
  واحده: { kind: "num", v: 1 },
  one: { kind: "num", v: 1 },
  اثنين: { kind: "num", v: 2 },
  اثنان: { kind: "num", v: 2 },
  اثنتين: { kind: "num", v: 2 },
  two: { kind: "num", v: 2 },
  ثلاث: { kind: "num", v: 3 },
  ثلاثه: { kind: "num", v: 3 },
  three: { kind: "num", v: 3 },
  اربع: { kind: "num", v: 4 },
  اربعه: { kind: "num", v: 4 },
  four: { kind: "num", v: 4 },
  خمس: { kind: "num", v: 5 },
  خمسه: { kind: "num", v: 5 },
  five: { kind: "num", v: 5 },
  ست: { kind: "num", v: 6 },
  سته: { kind: "num", v: 6 },
  six: { kind: "num", v: 6 },
  سبع: { kind: "num", v: 7 },
  سبعه: { kind: "num", v: 7 },
  seven: { kind: "num", v: 7 },
  ثمان: { kind: "num", v: 8 },
  ثماني: { kind: "num", v: 8 },
  ثمانيه: { kind: "num", v: 8 },
  eight: { kind: "num", v: 8 },
  تسع: { kind: "num", v: 9 },
  تسعه: { kind: "num", v: 9 },
  nine: { kind: "num", v: 9 },
  عشر: { kind: "num", v: 10 },
  عشره: { kind: "num", v: 10 },
  ten: { kind: "num", v: 10 },
  eleven: { kind: "num", v: 11 },
  twelve: { kind: "num", v: 12 },
  thirteen: { kind: "num", v: 13 },
  fourteen: { kind: "num", v: 14 },
  fifteen: { kind: "num", v: 15 },
  sixteen: { kind: "num", v: 16 },
  seventeen: { kind: "num", v: 17 },
  eighteen: { kind: "num", v: 18 },
  nineteen: { kind: "num", v: 19 },
  عشرين: { kind: "num", v: 20 },
  twenty: { kind: "num", v: 20 },
  ثلاثين: { kind: "num", v: 30 },
  thirty: { kind: "num", v: 30 },
  اربعين: { kind: "num", v: 40 },
  forty: { kind: "num", v: 40 },
  خمسين: { kind: "num", v: 50 },
  fifty: { kind: "num", v: 50 },
  ستين: { kind: "num", v: 60 },
  sixty: { kind: "num", v: 60 },
  سبعين: { kind: "num", v: 70 },
  seventy: { kind: "num", v: 70 },
  ثمانين: { kind: "num", v: 80 },
  eighty: { kind: "num", v: 80 },
  تسعين: { kind: "num", v: 90 },
  ninety: { kind: "num", v: 90 },
};

/**
 * Hundreds after normalize (ة→ه, أ→ا, ئ→ي).
 * Gulf: تلتمية، ربعمية، خمسمية، ستمية، سبعمية، تمنمية.
 * MSA: ثلاثمئة / ثلاثمائة and the same pattern through 900.
 */
const HUNDREDS: Record<string, number> = {
  تلتميه: 300,
  ثلاثميه: 300,
  ثلاثمايه: 300,
  ربعميه: 400,
  اربعميه: 400,
  اربعمايه: 400,
  خمسميه: 500,
  خمسمايه: 500,
  ستميه: 600,
  ستمايه: 600,
  سبعميه: 700,
  سبعمايه: 700,
  تمنميه: 800,
  ثمانميه: 800,
  ثمانمايه: 800,
  تسعميه: 900,
  تسعمايه: 900,
  ميتان: 200,
  مايتان: 200,
};

const APPROXIMATE = /(?:\babout\b|\baround\b|\bapprox(?:imately)?\b|\broughly\b|حوالي|تقريبا)/;

/** "about 1.2 million" / حوالي / تقريبا names a point, not a ceiling. */
export function isApproximateBudget(text: string): boolean {
  return APPROXIMATE.test(normalize(text));
}

function extractBudget(n: string): { min: number; max: number | null } | null {
  const cleaned = stripYearSuffix(stripNonBudgetCounts(n));
  const range = parseRange(cleaned);
  if (range) return spokenRangeBudget(range.low, range.high);
  const amount = parseAmount(cleaned);
  if (amount == null) return null;
  const mode = budgetMode(n);
  return spokenPointBudget(amount, mode);
}

/**
 * A plain rent budget, or "my budget is X" said per year (بالسنة), is about X
 * (±10%). "about/around/حوالي/تقريبا" is the same. Anything else, including
 * "up to X", stays max X and min about 0.8X.
 */
function budgetMode(n: string): "point" | "under" | "around" {
  if (isUnder(n)) return "under";
  if (APPROXIMATE.test(n)) return "around";
  if (isPlainBudget(n) && (extractIntent(n) === "rent" || isYearly(n))) return "around";
  return "point";
}

function isPlainBudget(n: string): boolean {
  return /(?:ميزانيتي|ميزانيه|\bmy budget\b|\bbudget is\b|\bbudget of\b)/.test(n);
}

function isYearly(n: string): boolean {
  return /(?:سنويا|بالسنه|في السنه|\/(?:yr|year|annum)\b|\b(?:per|a)\s+(?:year|annum)\b)/.test(n);
}

function stripYearSuffix(n: string): string {
  return n
    .replace(/\/(?:yr|year|annum)\b/g, " ")
    .replace(/\b(?:per|a)\s+(?:year|annum)\b/g, " ")
    .replace(/(?:سنويا|بالسنه|في السنه)/g, " ");
}

function isUnder(n: string): boolean {
  return /(\bunder\b|\bbelow\b|\bless than\b|\bup to\b|\bmax\b|اقل من|تحت|بحد اقصى|لا يتجاوز|لا يزيد)/.test(
    n,
  );
}

function stripNonBudgetCounts(n: string): string {
  return n
    .replace(/\b\d+\s*[- ]?(?:beds?|br|bhk|bedrooms?)\b/g, " ")
    .replace(/\b\d+\s*غرف\b/g, " ")
    .replace(/(?:واحده|اثنين|اثنتين|ثلاث|ثلاثه|اربع|اربعه|خمس|خمسه)\s*غرف/g, " ")
    .replace(/غرفتين|غرفتان|غرفه واحده|استوديو/g, " ")
    .replace(/\b\d[\d,]*\s*(?:sq\.?\s*ft|sqft)\b/g, " ");
}

function parseRange(n: string): { low: number; high: number } | null {
  const fromTo = n.match(
    /(?:من|بين|from|between)\s+(.+?)\s+(?:الى|الي|to|حتى|and|و)\s+(.+)/,
  );
  if (fromTo) {
    const pair = pairAmounts(fromTo[1], fromTo[2]);
    if (pair) return pair;
  }
  const andScale = n.match(
    /(\d+(?:\.\d+)?|[a-z]+)\s+and\s+(\d+(?:\.\d+)?|[a-z]+)\s+(million|thousand|m|k|مليون|الف)\b/,
  );
  if (andScale) {
    const pair = pairAmounts(`${andScale[1]} ${andScale[3]}`, `${andScale[2]} ${andScale[3]}`);
    if (pair) return pair;
  }
  const hyphen = n.match(
    /(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)(?:\s*(million|thousand|mn|مليون|الف|k|m))?(?=$|\s|[?.!,])/,
  );
  if (hyphen) {
    const scale = suffixScale(hyphen[3]);
    const low = Number(hyphen[1]) * (scale ?? 1);
    const high = Number(hyphen[2]) * (scale ?? 1);
    if ((!scale && (low < 10_000 || high < 10_000)) || !(high > low)) return null;
    return { low, high };
  }
  const worded = n.match(
    /(\d+(?:\.\d+)?|[a-z]+)\s+(?:to|-)\s+(\d+(?:\.\d+)?|[a-z]+)\s+(million|thousand|m|k)\b/,
  );
  if (worded) return pairAmounts(`${worded[1]} ${worded[3]}`, `${worded[2]} ${worded[3]}`);
  return null;
}

function pairAmounts(left: string, right: string): { low: number; high: number } | null {
  const low = parseAmount(left);
  const high = parseAmount(right);
  if (low == null || high == null || !(high > low)) return null;
  if (low < 10_000 && high < 10_000) return null;
  return { low, high };
}

function suffixScale(suffix: string | undefined): number | null {
  if (!suffix) return null;
  if (suffix === "k" || suffix === "الف" || suffix === "thousand") return 1_000;
  if (suffix === "m" || suffix === "mn" || suffix === "million" || suffix === "مليون") return 1_000_000;
  return null;
}

function parseAmount(n: string): number | null {
  const tokens: MoneyTok[] = [];
  for (const word of n.split(/\s+/)) {
    const tok = tokenFor(word);
    if (tok) tokens.push(tok);
  }
  if (tokens.length === 0) return null;
  return evalTokens(tokens);
}

function tokenFor(word: string): MoneyTok | null {
  const cleaned = word.replace(/^[^\w\u0600-\u06FF.]+|[^\w\u0600-\u06FF.]+$/g, "");
  if (!cleaned || cleaned === "و") return null;
  const direct = lookupMoney(cleaned);
  if (direct) return direct;
  if (cleaned.startsWith("و")) {
    const rest = lookupMoney(cleaned.slice(1));
    if (rest) return rest;
  }
  const digit = cleaned.match(/^(\d+(?:\.\d+)?)(million|thousand|mn|مليون|الف|k|m)?$/);
  if (!digit) return null;
  const scale = suffixScale(digit[2]) ?? 1;
  const value = Number(digit[1]) * scale;
  if (!Number.isFinite(value)) return null;
  return { kind: "num", v: value, scaled: scale !== 1 };
}

function lookupMoney(word: string): MoneyTok | null {
  const direct = MONEY_WORDS[word];
  if (direct) return direct;
  const hundred = HUNDREDS[word];
  if (hundred) return { kind: "num", v: hundred };
  return null;
}

function evalTokens(tokens: MoneyTok[]): number | null {
  let result = 0;
  let current = 0;
  let lastScale = 0;
  let sawScale = false;
  for (const tok of tokens) {
    if (tok.kind === "num" && tok.scaled) {
      result += tok.v;
      current = 0;
      sawScale = true;
      lastScale = tok.v >= 1_000_000 ? 1_000_000 : 1_000;
      continue;
    }
    if (tok.kind === "num") {
      current = current === 0 ? tok.v : current + tok.v;
      continue;
    }
    if (tok.kind === "frac") {
      if (current === 0 && result > 0 && lastScale > 0) {
        result += tok.v * lastScale;
        sawScale = true;
      } else {
        current = current === 0 ? tok.v : current + tok.v;
      }
      continue;
    }
    if (tok.kind === "dual") {
      if (tok.v >= 1000) {
        result += tok.v;
        current = 0;
        sawScale = true;
        lastScale = tok.v >= 1_000_000 ? 1_000_000 : 1_000;
      } else {
        current = current === 0 ? tok.v : current + tok.v;
      }
      continue;
    }
    const scale = tok.v;
    current = (current === 0 ? 1 : current) * scale;
    sawScale = true;
    lastScale = scale;
    if (scale >= 1000) {
      result += current;
      current = 0;
    }
  }
  const total = result + current;
  if (!Number.isFinite(total) || total <= 0) return null;
  if (!sawScale && total < 10_000) return null;
  return Math.round(total);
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
