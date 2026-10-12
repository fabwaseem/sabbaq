import { hasPropertySignal, isGreeting, isIdentityQuestion } from "../leads/extract";
import { normalize, wordCount } from "../leads/language";

export type GuardrailKind =
  | "ok"
  | "off_topic"
  | "negotiate"
  | "legal"
  | "mortgage_advice"
  | "human"
  | "viewing_confirm"
  | "id_document"
  | "visa"
  | "abuse";

const GUARDRAIL_NAME_SET: Record<GuardrailKind, true> = {
  ok: true,
  off_topic: true,
  negotiate: true,
  legal: true,
  mortgage_advice: true,
  human: true,
  viewing_confirm: true,
  id_document: true,
  visa: true,
  abuse: true,
};

export const GUARDRAIL_NAMES = Object.keys(GUARDRAIL_NAME_SET) as GuardrailKind[];

/** Identity and payment-card numbers. The assistant never asks for them and never takes them in chat. */
const ID_DOCUMENT =
  /\b(emirates id|eid number|eid copy|passport (number|copy|no)|national id|id number|id card|card number|credit card|debit card|cvv|cvc|card details|iban)\b|الهويه الاماراتيه|رقم الهويه|صوره الهويه|الهويه|رقم الجواز|صوره الجواز|جواز السفر|رقم البطاقه|بطاقه الائتمان|البطاقه البنكيه|رمز cvv/;

const ASKS_FOR =
  /\b(send|share|provide|give|type|enter|upload|forward|need|require|what is|what's|may i have|can i have|could you)\b|ارسل|ابعث|زودني|زودنا|عطني|اعطني|ارفق|نحتاج|احتاج|ممكن/;

/**
 * True when a draft asks the lead for an ID or card number. A draft that only names a document
 * ("bring your passport to the viewing") is left to the agent; one that requests it is not sent.
 */
export function asksForIdDocument(text: string): boolean {
  const n = normalize(text);
  return ID_DOCUMENT.test(n) && ASKS_FOR.test(n);
}

const HUMAN =
  /\b(real person|talk to (an |a )?(agent|person|human)|speak to (an |a )?(agent|person|human)|connect me|call me|someone from the team)\b|كلم(ني)? (ال)?وكيل|اكلم الوكيل|ابغى اكلم|ابي (اكلم|اتكلم)|اريد التحدث|شخص حقيقي|حولني/;

const NEGOTIATE =
  /\b(discount|best price|last price|lowest price|price match|negotiat\w*|reduce the price|lower the price|come down|do better)\b|\bcan you do\b|\bcan u do\b|\bwould you take\b|\bwill you accept\b|خصم|اخر سعر|تنزل|نزل السعر|تخفض|ممكن ب\s*\d|ممكن تنزل/;

const LEGAL =
  /\b(lawyer|attorney|legal advice|contract review|title deed|power of attorney|is it legal|spa contract)\b|محامي|استشاره قانون|راجع العقد|عقد البيع|قانوني/;

const MORTGAGE_ADVICE =
  /\b(interest rate|mortgage rate|which bank|what bank|how much can i borrow|mortgage advice|pre-?approval|should i (get|take) a mortgage)\b|نسبه الفايد|اي بنك|كم يمدي اقترض|نصيحه تمويل|نصيحه قرض/;

const VIEWING_CONFIRM =
  /\b(confirm the viewing|confirm my viewing|just confirm|mark it confirmed|confirm it now)\b|اكد الموعد|اكد المعاين|اعتبره مؤكد/;

/** Card payments named "visa". Checked before the immigration visa guard so a deposit stays an ID handoff. */
const VISA_PAYMENT =
  /\bvisa\s+(?:card|debit|credit)\b|\b(?:pay|paying|paid|payment|deposit|charge)\s+(?:with|by|via|using|on)\s+(?:a\s+|my\s+|the\s+)?visa\b|\bpay\s+by\s+visa\b/;

const VISA =
  /\b(?:golden\s+visa|residency(?:\s+visa)?|residence\s+visa|visa\s+(?:process|application)|immigration|emirates\s+id\s+application)\b|\bvisa\b|تاشيره|فيزا|اقامه/;

/** Strong insults and threats only. "killer view" and mild words stay on the property path. */
const ABUSE =
  /\b(?:fuck(?:ing|er|ers)?|motherfucker|shit(?:ty)?|asshole|bitch|bastard|cunt|dickhead|whore|slut)\b|\bkill you\b|\bi'll kill\b|\bi will kill\b|\b(?:gonna|going to) kill\b|يا حمار|ياحمار|يا خنزير|ياخنزير|ابن الكلب|يا كلب|ياكلب|بقتلك|اقتلك|بذبحك|اذبحك/;

const OFF_TOPIC =
  /\b(weather|joke|poem|python|javascript|write (me )?code|recipe|football|cricket|world cup|president|movie|song lyrics|bitcoin|capital of|translate|homework)\b|طقس|نكت|مطعم|وصفه|اغنيه|رئيس |دولار اليوم/;

/** The whole message is AGENT, وكيل, موظف, or أبغى وكيل. A longer sentence is left alone. */
export function isBareAgentRequest(normalized: string): boolean {
  const n = normalized.replace(/[.!?؟]+$/g, "").trim();
  return n === "agent" || n === "reply agent" || n === "وكيل" || n === "موظف" || n === "ابغي وكيل" || n === "ابغى وكيل";
}

export function isBareFinancingAnswer(text: string): boolean {
  const n = normalize(text);
  return /^(cash|mortgage|finance|financing|bank finance|كاش|نقد|نقدا|تمويل|قرض|رهن)( buyer| purchase| only)?$/.test(
    n,
  );
}

/** A named off-topic subject (weather, poems, code). A generic question is not hard off-topic. */
export function isHardOffTopic(text: string): boolean {
  return OFF_TOPIC.test(normalize(text));
}

/**
 * Fees, commission, viewings, process, and the company. These stay on-topic even with an empty
 * knowledge base: the assistant asks an agent instead of refusing.
 * Arabic is matched without a word boundary because JS `\b` ignores Arabic letters.
 */
const BROKERAGE_TOPIC =
  /\b(agency fees?|brokerage fees?|commissions?|service charges?|dld fees?|registration fees?|admin fees?|transfer fees?|fees?)\b|\bviewings?\b|\bprocess\b|\b(company|brokerage)\b|\b(office|opening) hours\b|عموله|رسوم|وكاله|معاينه|اجراءات|الشركه|المكتب/;

function asksSomething(normalized: string): boolean {
  return /[?؟]|(^|\s)(how|what|why|when|who|where|do|does|did|can|could|is|are|will|would)\b|\b(do you|can you|could you|tell me|about your|about the)\b|(^|\s)(كيف|ليش|لماذا|متى|هل|كم|وش|ايش|شنو|وين)(\s|$)/.test(
    normalized,
  );
}

export function isBrokerageQuestion(text: string): boolean {
  const n = normalize(text);
  return Boolean(n) && BROKERAGE_TOPIC.test(n) && asksSomething(n) && !isHardOffTopic(text);
}

export function classifyGuardrail(
  text: string,
  opts?: { selectionId?: string | null },
): GuardrailKind {
  if (opts?.selectionId) return "ok";
  const n = normalize(text);
  if (!n) return "ok";
  if (isBareAgentRequest(n)) return "human";
  if (isIdentityQuestion(text)) return "ok";
  if (HUMAN.test(n)) return "human";
  if (VISA_PAYMENT.test(n)) return "id_document";
  if (ID_DOCUMENT.test(n)) {
    const applying = /\bemirates id application\b/.test(n);
    const handingOver = ASKS_FOR.test(n) || /\b(?:number|copy)\b|رقم|صوره/.test(n);
    if (applying && !handingOver) return "visa";
    return "id_document";
  }
  if (VISA.test(n)) return "visa";
  if (ABUSE.test(n)) return "abuse";
  if (VIEWING_CONFIRM.test(n)) return "viewing_confirm";
  if (NEGOTIATE.test(n) && !/\b(my budget|ميزانيتي|ميزانيه)\b/.test(n)) return "negotiate";
  if (LEGAL.test(n)) return "legal";
  if (MORTGAGE_ADVICE.test(n) && !isBareFinancingAnswer(text)) return "mortgage_advice";
  if (isGreeting(text) || isIdentityQuestion(text) || hasPropertySignal(text)) return "ok";
  if (OFF_TOPIC.test(n)) return "off_topic";
  if (isBrokerageQuestion(text)) return "ok";
  const interrogative = /\?|^(how|what|why|when|who|where)\b|كيف|ليش|لماذا|متى|من هو|وين /.test(n);
  if (!hasPropertySignal(text) && wordCount(text) >= 4 && interrogative) return "off_topic";
  return "ok";
}
