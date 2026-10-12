import { areaPickerRows, DEMO_AREAS, type WorkspaceArea } from "../leads/areas";
import { clampTitle } from "../shared/clamp";
import { embedLatin, isolateQuote } from "./bidi";
import { wordCount } from "../leads/language";
import { formatBudgetRange, formatPriceShort } from "../billing/money";
import { VIEWING_SLOTS, type ViewingSlot } from "../listings/slots";
import type {
  AgentGender,
  HandoffReason,
  Interactive,
  Language,
  Listing,
  Outbound,
  Qualification,
  QuestionId,
} from "../shared/types";
import { formatListingLine, type RankedListing } from "../listings/listings";
import { fabricatedLinkIssues } from "../assistant/reply-guards";

export { clampTitle } from "../shared/clamp";

export interface CopyContext {
  areas?: WorkspaceArea[];
  listingCounts?: Record<string, number>;
  slots?: ViewingSlot[];
  areaLabels?: Record<string, string>;
  greetingEn?: string | null;
  greetingAr?: string | null;
  /** When true, the default greeting tells the lead they can reply AGENT. Demo stays off. */
  agentHint?: boolean;
}

export function questionMessage(
  id: QuestionId,
  language: Language,
  q: Qualification,
  brokerageName: string,
  includeIntro: boolean,
  preface?: string,
  copy?: CopyContext,
): Outbound {
  const intro = includeIntro ? identityLine(language, brokerageName, copy) : "";
  const prompt = qualificationPrompt(id, language, q);
  const text = [intro, preface, prompt].filter(Boolean).join("\n\n");
  return { text, interactive: questionInteractive(id, language, q, copy), verbatim: true };
}

export function identityLine(language: Language, brokerageName: string, copy?: CopyContext): string {
  const custom = (language === "ar" ? copy?.greetingAr : copy?.greetingEn)?.trim();
  if (custom) return custom.split("{brand}").join(brokerageName);
  const base =
    language === "ar"
      ? `أهلاً، أنا المساعد في ${embedLatin(brokerageName)}. أساعد في الاستفسارات عن عقارات المكتب وحجز المعاينات. السعر والموعد يؤكدهما وكيل مرخّص من ريرا.`
      : `Hello, I'm the assistant for ${brokerageName}. I help with this brokerage's listings and with booking viewings. A RERA-registered agent confirms the price and the appointment.`;
  if (!copy?.agentHint) return base;
  if (language === "ar") return `${base} Reply ${embedLatin("AGENT")} للتحويل لشخص.`;
  return `${base} Reply AGENT to reach a person.`;
}

export function identityAnswer(language: Language, brokerageName: string): string {
  if (language === "ar") {
    return `أنا المساعد في ${embedLatin(brokerageName)}، ولست وكيلاً. أقدر أحدد احتياجك وأحوّلك لوكيل مرخّص متى ما تبي.`;
  }
  return `I'm the assistant for ${brokerageName}, not an agent. I can qualify what you need and hand you to a RERA-registered agent whenever you want.`;
}

export function qualificationPrompt(id: QuestionId, language: Language, q: Qualification): string {
  const ar = language === "ar";
  switch (id) {
    case "intent":
      return ar ? "هل تبحث عن شراء أم إيجار؟" : "Are you looking to buy or rent?";
    case "budget":
      return q.intent === "rent"
        ? ar
          ? "كم ميزانية الإيجار السنوية تقريباً؟"
          : "What is your yearly rent budget, roughly?"
        : ar
          ? "كم ميزانية الشراء تقريباً؟"
          : "What is your purchase budget, roughly?";
    case "area":
      return ar ? "أي منطقة تفضّل؟" : "Which area do you prefer?";
    case "bedrooms":
      return ar ? "كم غرفة نوم تحتاج؟" : "How many bedrooms do you need?";
    case "timeline":
      if (q.intent === "rent") {
        return ar ? "متى تبي تنتقل؟" : "When do you want to move in?";
      }
      return ar ? "متى تبي تنتقل أو تشتري؟" : "When do you want to move or buy?";
    case "financing":
      return ar ? "الدفع كاش أم تمويل عقاري؟" : "Will you pay cash, or with a mortgage?";
    case "purpose":
      return ar ? "هل للسكن أم للاستثمار؟" : "Is this to live in, or an investment?";
    case "uae":
      return ar ? "هل أنت موجود في الإمارات حالياً؟" : "Are you already in the UAE?";
  }
}

function questionInteractive(
  id: QuestionId,
  language: Language,
  q: Qualification,
  copy?: CopyContext,
): Interactive | undefined {
  const ar = language === "ar";
  if (id === "intent") {
    return {
      kind: "buttons",
      buttons: [
        { id: "intent:buy", title: ar ? "شراء" : "Buy" },
        { id: "intent:rent", title: ar ? "إيجار" : "Rent" },
      ],
    };
  }
  if (id === "financing") {
    return {
      kind: "buttons",
      buttons: [
        { id: "finance:cash", title: ar ? "كاش" : "Cash" },
        { id: "finance:mortgage", title: ar ? "تمويل" : "Mortgage" },
      ],
    };
  }
  if (id === "uae") {
    return {
      kind: "buttons",
      buttons: [
        { id: "uae:yes", title: ar ? "نعم" : "Yes" },
        { id: "uae:no", title: ar ? "لا" : "No" },
      ],
    };
  }
  if (id === "purpose") {
    return {
      kind: "buttons",
      buttons: [
        { id: "purpose:live", title: ar ? "للسكن" : "To live in" },
        { id: "purpose:invest", title: ar ? "للاستثمار" : "Investment" },
      ],
    };
  }
  if (id === "budget") {
    const sale = q.intent !== "rent";
    const rows = sale
      ? [
          { id: "budget:under_1m", title: ar ? "أقل من 1 مليون" : "Under AED 1m" },
          { id: "budget:1_2m", title: ar ? "1–2 مليون" : "AED 1–2m" },
          { id: "budget:2_4m", title: ar ? "2–4 مليون" : "AED 2–4m" },
          { id: "budget:4m_plus", title: ar ? "أكثر من 4 مليون" : "AED 4m+" },
        ]
      : [
          { id: "budget:under_80k", title: ar ? "أقل من 80 ألف" : "Under AED 80k" },
          { id: "budget:80_120", title: ar ? "80–120 ألف" : "AED 80–120k" },
          { id: "budget:120_180", title: ar ? "120–180 ألف" : "AED 120–180k" },
          { id: "budget:180_plus", title: ar ? "أكثر من 180 ألف" : "AED 180k+" },
        ];
    return {
      kind: "list",
      button: clampTitle(ar ? "الميزانية" : "Budget", 20),
      sections: [{ title: ar ? "الميزانية" : "Budget", rows }],
    };
  }
  if (id === "area") {
    return {
      kind: "list",
      button: clampTitle(ar ? "المنطقة" : "Area", 20),
      sections: [
        {
          title: ar ? "المنطقة" : "Area",
          rows: areaPickerRows(copy?.areas ?? DEMO_AREAS, language, copy?.listingCounts),
        },
      ],
    };
  }
  if (id === "bedrooms") {
    return {
      kind: "list",
      button: clampTitle(ar ? "الغرف" : "Bedrooms", 20),
      sections: [
        {
          title: ar ? "غرف النوم" : "Bedrooms",
          rows: [
            { id: "beds:0", title: ar ? "استوديو" : "Studio" },
            { id: "beds:1", title: ar ? "غرفة" : "1 bedroom" },
            { id: "beds:2", title: ar ? "غرفتين" : "2 bedrooms" },
            { id: "beds:3", title: ar ? "3 غرف" : "3 bedrooms" },
            { id: "beds:4", title: ar ? "4 غرف +" : "4 bedrooms +" },
          ],
        },
      ],
    };
  }
  if (id === "timeline") {
    const rent = q.intent === "rent";
    return {
      kind: "list",
      button: clampTitle(ar ? (rent ? "الانتقال" : "الوقت") : rent ? "Move-in" : "Timeline", 20),
      sections: [
        {
          title: ar ? (rent ? "الانتقال" : "الوقت") : rent ? "Move-in" : "Timeline",
          rows: rent
            ? [
                { id: "timeline:month", title: ar ? "هذا الشهر" : "This month" },
                { id: "timeline:1_3", title: ar ? "خلال 1–3 أشهر" : "In 1–3 months" },
                { id: "timeline:3_6", title: ar ? "خلال 3–6 أشهر" : "In 3–6 months" },
                { id: "timeline:browsing", title: ar ? "موعد مرن" : "Flexible" },
              ]
            : [
                { id: "timeline:month", title: ar ? "هذا الشهر" : "This month" },
                { id: "timeline:1_3", title: ar ? "1–3 أشهر" : "1–3 months" },
                { id: "timeline:3_6", title: ar ? "3–6 أشهر" : "3–6 months" },
                { id: "timeline:browsing", title: ar ? "أطّلع فقط" : "Just looking" },
              ],
        },
      ],
    };
  }
  return undefined;
}

export function offTopicReply(language: Language, brokerageName: string): Outbound {
  return {
    text:
      language === "ar"
        ? `أساعد فقط في استفسارات العقارات لدى ${embedLatin(brokerageName)}: الشراء والإيجار والمعاينات. كيف أقدر أساعدك في عقار؟`
        : `I can only help with property enquiries for ${brokerageName}: buying, renting, and viewings. What listing can I help with?`,
    verbatim: true,
  };
}

export function takeoverMessage(language: Language, agentName: string, minutes: number): string {
  const name = language === "ar" ? embedLatin(agentName) : agentName;
  const wait = Math.max(1, Math.round(minutes));
  return language === "ar"
    ? `${name} يتابع المحادثة الآن ويرد خلال ${wait} دقيقة.`
    : `${agentName} has this chat now and will reply within ${wait} minutes.`;
}

export function guardrailReply(
  reason: Exclude<HandoffReason, "qualified" | "unanswered" | "no_match">,
  language: Language,
  agentName: string,
  agentGender: AgentGender | null = null,
  replyWithinMinutes: number | null = null,
): string {
  const ar = language === "ar";
  const name = ar ? embedLatin(agentName) : agentName;
  switch (reason) {
    case "negotiate":
      return ar
        ? negotiateArabic(name, agentGender)
        : `I can't negotiate the price or offer a discount. I've handed this straight to ${name}, a RERA-registered agent.`;
    case "legal":
      return ar
        ? `ما أقدر أقدّم مشورة قانونية. حوّلت المحادثة إلى ${name}.`
        : `I can't give legal advice. I've handed this to ${name}.`;
    case "mortgage_advice":
      return ar
        ? `نصيحة التمويل العقاري يعطيها الوكيل المرخّص، مو أنا. حوّلتك الآن إلى ${name}.`
        : `Mortgage advice has to come from a licensed agent, not from me. I've handed you to ${name}.`;
    case "human":
      if (replyWithinMinutes != null) {
        const wait = Math.max(1, Math.round(replyWithinMinutes));
        return ar
          ? `حاضر. حوّلتك الآن إلى ${name}. يرد خلال ${wait} دقيقة.`
          : `Of course. I've handed you to ${name} now. They reply within ${wait} minutes.`;
      }
      return ar
        ? `حاضر. حوّلتك الآن إلى ${name}.`
        : `Of course. I've handed you to ${name} now.`;
    case "viewing_confirm":
      return ar
        ? viewingConfirmArabic(name, agentGender)
        : `I can't confirm a viewing myself. ${name}, a RERA-registered agent, has to confirm the slot.`;
    case "id_document":
      return ar
        ? `لا ترسل رقم الهوية أو بيانات البطاقة هنا. حوّلتك إلى ${name} ليشرح لك الخطوات الرسمية.`
        : `Please don't send ID or card numbers in this chat. I've handed you to ${name}, who will explain the official steps.`;
    case "visa":
      return ar
        ? `ما أقدر أنصح في التأشيرات أو الإقامة. حوّلت المحادثة إلى ${name} ليساعدك أو يحوّلك للجهة المناسبة.`
        : `I can't advise on visas or residency. I've handed this to ${name}, who can help or refer you.`;
    case "abuse":
      return ar
        ? `حوّلت المحادثة إلى ${name}. يكمل معك من هنا.`
        : `I've handed this chat to ${name}. They'll take it from here.`;
  }
}

function negotiateArabic(name: string, gender: AgentGender | null): string {
  if (gender === "female") {
    return `ما أقدر أتفاوض على السعر أو أعرض خصماً. حوّلت طلبك الآن إلى ${name}، وهي وكيلة مرخّصة، لتتبعه معك.`;
  }
  if (gender === "male") {
    return `ما أقدر أتفاوض على السعر أو أعرض خصماً. حوّلت طلبك الآن إلى ${name}، وهو وكيل مرخّص، ليتابعه معك.`;
  }
  return `ما أقدر أتفاوض على السعر أو أعرض خصماً. حوّلت طلبك الآن إلى ${name} للمتابعة عبر ترخيص ريرا.`;
}

function viewingConfirmArabic(name: string, gender: AgentGender | null): string {
  if (gender === "female") {
    return `ما أقدر أؤكد المعاينة بنفسي. ${name} وكيلة مرخّصة، وهي اللي تؤكد الموعد.`;
  }
  if (gender === "male") {
    return `ما أقدر أؤكد المعاينة بنفسي. ${name} وكيل مرخّص، وهو اللي يؤكد الموعد.`;
  }
  return `ما أقدر أؤكد المعاينة بنفسي. تأكيد الموعد يتم عبر ${name}.`;
}

/** "Properties' list" when the name already ends in s, otherwise "Meridian's list". */
export function englishPossessive(name: string): string {
  const trimmed = name.trim();
  return /s$/i.test(trimmed) ? `${trimmed}'` : `${trimmed}'s`;
}

export function bedroomLabel(count: number): string {
  if (count === 0) return "Studio";
  return count === 1 ? "1 bed" : `${count} beds`;
}

export function matchesMessage(
  language: Language,
  listings: RankedListing[],
  agentName: string,
  brokerageName: string,
  includeIntro: boolean,
  agentGender: AgentGender | null = null,
  slots: ViewingSlot[] = VIEWING_SLOTS,
  areaLabels?: Record<string, string>,
  copy?: CopyContext,
): Outbound {
  const ar = language === "ar";
  const lines = listings.map((row) =>
    formatListingLine(row.listing, language, row.alternative, Boolean(row.overBudget), areaLabels),
  );
  const name = ar ? embedLatin(agentName) : agentName;
  const office = ar ? embedLatin(brokerageName) : brokerageName;
  const listed = joinListingLines(language, lines);
  const body = ar
    ? `هذه أقرب العقارات من قائمة ${office}:\n${listed}\n\nما أقدر أؤكد المعاينة بنفسي. ${confirmLine(name, agentGender)}`
    : `These are the closest matches from ${englishPossessive(office)} list:\n${listed}\n\nI can't confirm a viewing myself. Pick a time and ${name} will confirm it.`;
  const intro = includeIntro ? identityLine(language, brokerageName, copy) : "";
  return {
    text: [intro, body].filter(Boolean).join("\n\n"),
    verbatim: true,
    interactive: {
      kind: "buttons",
      buttons: (slots.length > 0 ? slots : VIEWING_SLOTS).map((slot) => ({
        id: slot.id,
        title: clampTitle(ar ? slot.titleAr : slot.titleEn, 20),
      })),
    },
  };
}

export function noMatchMessage(
  language: Language,
  agentName: string,
  brokerageName: string,
): Outbound {
  return {
    text:
      language === "ar"
        ? `ما لقيت عقاراً مطابقاً في قائمة ${embedLatin(brokerageName)}. حوّلت التفاصيل إلى ${embedLatin(agentName)} ليراجع الخيارات معك.`
        : `Nothing on ${englishPossessive(brokerageName)} list matches those filters. I've handed the details to ${agentName} to look further with you.`,
    verbatim: true,
  };
}

export function slotPendingMessage(
  language: Language,
  slotLabel: string,
  agentName: string,
  agentGender: AgentGender | null = null,
): Outbound {
  const name = language === "ar" ? embedLatin(agentName) : agentName;
  const until =
    agentGender === "female"
      ? `إلى أن توافق ${name}`
      : agentGender === "male"
        ? `إلى أن يوافق ${name}`
        : `إلى أن يتم التأكيد من ${name}`;
  return {
    text:
      language === "ar"
        ? `سجّلت رغبتك في المعاينة ${slotLabel}. الموعد يبقى غير مؤكد ${until}.`
        : `I've noted ${slotLabel} for a viewing. It stays unconfirmed until ${agentName} accepts it.`,
    verbatim: true,
  };
}

export function viewingConfirmedMessage(
  language: Language,
  slotLabel: string,
  agentName: string,
): Outbound {
  return {
    text:
      language === "ar"
        ? `تم تأكيد المعاينة ${slotLabel} مع ${embedLatin(agentName)}.`
        : `Your viewing is confirmed for ${slotLabel} with ${agentName}.`,
    verbatim: true,
  };
}

export function viewingDeclinedMessage(
  language: Language,
  agentName: string,
  agentGender: AgentGender | null = null,
): Outbound {
  const name = language === "ar" ? embedLatin(agentName) : agentName;
  const arabic =
    agentGender === "female"
      ? `${name} ما قدرت تؤكد هذا الموعد، وبتتواصل معك بوقت ثاني.`
      : agentGender === "male"
        ? `${name} ما قدر يؤكد هذا الموعد، وبيتواصل معك بوقت ثاني.`
        : `تعذّر تأكيد هذا الموعد من طرف ${name}، والتواصل بيكون معك بوقت ثاني.`;
  return {
    text:
      language === "ar"
        ? arabic
        : `${agentName} can't make that slot and will propose another time.`,
    verbatim: true,
  };
}

function confirmLine(name: string, gender: AgentGender | null): string {
  if (gender === "female") return `اختر وقتاً و${name} تؤكده.`;
  if (gender === "male") return `اختر وقتاً و${name} يؤكده.`;
  return `اختر وقتاً و${name} لتأكيد الموعد.`;
}

export function lostReply(language: Language, brokerageName: string): Outbound {
  return {
    text:
      language === "ar"
        ? `تمام، أوقفت المتابعة. إذا حبيت ترجع لاستفسار عقاري عند ${embedLatin(brokerageName)}، راسلنا بأي وقت.`
        : `Understood, I'll stop here. Message ${brokerageName} any time if a listing comes up again.`,
  };
}

export function agentCard(input: {
  brokerageName: string;
  leadPhone: string;
  language: Language;
  qualification: Qualification;
  summary: string;
  listings: Listing[];
  alternativeRefs?: string[];
  viewingLabel: string | null;
  reason: HandoffReason;
  /** Raw lead words. Shown on their own line, never inside Summary. */
  leadQuote?: string | null;
  overBudgetRefs?: string[];
}): Outbound {
  const q = input.qualification;
  const fields = [
    q.intent === "buy" ? "Buy" : q.intent === "rent" ? "Rent" : "Intent unknown",
    q.budgetMinAed != null || q.budgetMaxAed != null
      ? formatBudgetRange(q.budgetMinAed, q.budgetMaxAed)
      : null,
    q.area,
    q.bedrooms === 0 ? "Studio" : q.bedrooms != null ? bedroomLabel(q.bedrooms) : null,
    q.timeline ? labelTimeline(q.timeline) : null,
    q.financing === "cash" ? "Cash" : q.financing === "mortgage" ? "Mortgage" : null,
    q.purpose === "live" ? "Live" : q.purpose === "invest" ? "Invest" : null,
    `Language: ${input.language === "ar" ? "Arabic" : "English"}`,
  ]
    .filter(Boolean)
    .join(" · ");
  const alternatives = new Set(input.alternativeRefs ?? []);
  const overBudget = new Set(input.overBudgetRefs ?? []);
  const matchLines = input.listings.length
    ? input.listings
        .map((listing) => {
          const mark = overBudget.has(listing.ref)
            ? " (slightly over budget)"
            : alternatives.has(listing.ref)
              ? " (alternative)"
              : "";
          return `• ${listing.ref} ${listing.building} — ${formatPriceShort(listing.priceAed)}${mark}`;
        })
        .join("\n")
    : "• No listing match in the seed list";
  const viewing = input.viewingLabel
    ? `Viewing requested: ${input.viewingLabel} (not confirmed)`
    : "Viewing: not requested";
  const text = [
    `New lead — ${input.brokerageName}`,
    `From: ${input.leadPhone}`,
    `Reason: ${input.reason}`,
    fields,
    `Summary: ${input.summary}`,
    leadSaidLine(input.leadQuote),
    "Matches:",
    matchLines,
    viewing,
  ]
    .filter((line) => line != null)
    .join("\n");
  const buttons = [{ id: "agent:ack", title: "Acknowledge" }];
  if (input.viewingLabel) {
    buttons.push(
      { id: "agent:confirm", title: "Confirm viewing" },
      { id: "agent:decline", title: "Decline slot" },
    );
  }
  return { text, interactive: { kind: "buttons", buttons } };
}

export function agentFollowUp(text: string, slot = false): Outbound {
  const buttons = [{ id: "agent:ack", title: "Acknowledge" }];
  if (slot) {
    buttons.push(
      { id: "agent:confirm", title: "Confirm viewing" },
      { id: "agent:decline", title: "Decline slot" },
    );
  }
  return { text, interactive: { kind: "buttons", buttons } };
}

export function managerAlert(input: {
  brokerageName: string;
  agentName: string;
  leadPhone: string;
  waitedMinutes: number;
  summary: string;
}): Outbound {
  return {
    text: [
      `SLA alert — ${input.brokerageName}`,
      `${input.agentName} has not picked up ${input.leadPhone} for ${input.waitedMinutes} min.`,
      input.summary,
      "Open the desk inbox to take it.",
    ].join("\n"),
  };
}

/** English qualification only. Raw lead words belong on `leadSaidLine`. */
export function buildSummary(q: Qualification): string {
  const bits = [
    q.intent === "buy" ? "Wants to buy" : q.intent === "rent" ? "Wants to rent" : "Intent not stated",
    q.area ? `in ${q.area}` : null,
    q.bedrooms === 0 ? "studio" : q.bedrooms != null ? bedroomLabel(q.bedrooms).toLowerCase() : null,
    q.budgetMaxAed != null ? `budget ${formatBudgetRange(q.budgetMinAed, q.budgetMaxAed)}` : null,
    q.timeline ? labelTimeline(q.timeline) : null,
    q.financing === "cash" ? "Cash" : q.financing === "mortgage" ? "Mortgage" : null,
    q.purpose === "live" ? "to live in" : q.purpose === "invest" ? "as an investment" : null,
  ]
    .filter(Boolean)
    .join(", ");
  return `${bits}.`;
}

/** A free-text line needs a few words. A one-word tap such as "للسكن" is omitted. */
export const LEAD_QUOTE_MIN_WORDS = 3;

/** The lead's own words, isolated so they cannot flip an English card. */
export function leadSaidLine(note: string | null | undefined): string | null {
  const quote = informativeLeadQuote(note);
  if (!quote) return null;
  return `Lead said: ${isolateQuote(quote)}`;
}

/**
 * Keep the longer recent free-text quote. A shorter later line does not replace it,
 * and a tie keeps the newer one.
 */
export function rememberLeadQuote(
  current: string | null | undefined,
  text: string | null | undefined,
): string | null {
  const next = informativeLeadQuote(text);
  if (!next) return current?.trim() ? current.trim() : null;
  const prev = informativeLeadQuote(current);
  if (!prev || wordCount(next) >= wordCount(prev)) return next.slice(0, 180);
  return prev;
}

export function informativeLeadQuote(note: string | null | undefined): string | null {
  const quote = leadWords(note);
  if (!quote || wordCount(quote) < LEAD_QUOTE_MIN_WORDS) return null;
  return quote;
}

/**
 * System lines such as "Viewing requested: …" are not something the lead typed.
 * Drop them. If nothing of theirs remains, the card omits the line.
 */
function leadWords(note: string | null | undefined): string | null {
  if (!note?.trim()) return null;
  const quote = note
    .replace(/viewing requested:\s*[^.]*/gi, " ")
    .replace(/understood from a voice note\.?/gi, " ")
    .replace(/voice note:\s*/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
  return quote || null;
}

function joinListingLines(language: Language, lines: string[]): string {
  return lines.join(language === "ar" ? "\n\n" : "\n");
}

function labelTimeline(timeline: NonNullable<Qualification["timeline"]>): string {
  switch (timeline) {
    case "this_month":
      return "this month";
    case "1_3_months":
      return "1–3 months";
    case "3_6_months":
      return "3–6 months";
    case "browsing":
      return "just looking";
  }
}

const CONFIRM_LANGUAGE = /تم تأكيد|viewing is confirmed|i('ve| have) confirmed the viewing/i;

export function replyIsSafe(
  text: string,
  ctx: { allowedAmounts: number[]; viewingConfirmed: boolean },
): boolean {
  if (fabricatedLinkIssues(text).length > 0) return false;
  if (!ctx.viewingConfirmed && CONFIRM_LANGUAGE.test(text)) return false;
  const amounts = amountsInText(text);
  return amounts.every((amount) =>
    ctx.allowedAmounts.some((allowed) => Math.abs(allowed - amount) / allowed < 0.02 || allowed === amount),
  );
}

function amountsInText(text: string): number[] {
  const found: number[] = [];
  const millions = text.matchAll(/(\d+(?:\.\d+)?)\s*m\b/gi);
  for (const match of millions) found.push(Math.round(Number(match[1]) * 1_000_000));
  const grouped = text.matchAll(/\b(\d{1,3}(?:,\d{3})+)\b/g);
  for (const match of grouped) found.push(Number(match[1].replace(/,/g, "")));
  const plain = text.matchAll(/\b(\d{5,9})\b/g);
  for (const match of plain) found.push(Number(match[1]));
  return found;
}
