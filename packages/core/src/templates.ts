/** Which approved utility template can stand in for a free-form send outside the 24h window. */
export function templateForOutbound(audience: string, body: string): "lead_assigned_v1" | "sla_alert_v1" | "viewing_confirmed_v1" | null {
  if (audience === "agent") return "lead_assigned_v1";
  if (audience === "manager") return "sla_alert_v1";
  if (audience === "lead" && /viewing is confirmed|تم تأكيد المعاينة/i.test(body)) return "viewing_confirmed_v1";
  return null;
}

export interface DefaultTemplate {
  name: string;
  language: "en" | "ar";
  category: "UTILITY";
  body: string;
  /** One sample value per `{{n}}`, in order. Meta refuses a variable body without them. */
  examples?: string[];
}

export const DEFAULT_TEMPLATES: DefaultTemplate[] = [
  { name: "lead_assigned_v1", language: "en", category: "UTILITY", body: "A new lead is waiting in the desk." },
  { name: "lead_assigned_v1", language: "ar", category: "UTILITY", body: "هناك عميل جديد بانتظارك في المكتب." },
  { name: "sla_alert_v1", language: "en", category: "UTILITY", body: "A lead is waiting past the response time." },
  { name: "sla_alert_v1", language: "ar", category: "UTILITY", body: "هناك عميل تجاوز وقت الرد." },
  { name: "viewing_confirmed_v1", language: "en", category: "UTILITY", body: "Your viewing is confirmed. The chat has the time." },
  { name: "viewing_confirmed_v1", language: "ar", category: "UTILITY", body: "تم تأكيد المعاينة. تفاصيل الموعد في المحادثة." },
  {
    name: "lead_followup_v1",
    language: "en",
    category: "UTILITY",
    body: "Hi {{1}}, following up on your enquiry about {{2}}. Reply here and we will send the details.",
    examples: ["Sara", "a 2 bedroom apartment in JVC"],
  },
  {
    name: "lead_followup_v1",
    language: "ar",
    category: "UTILITY",
    body: "مرحبًا {{1}}، نتابع معك استفسارك عن {{2}}. رد هنا وسنرسل لك التفاصيل.",
    examples: ["سارة", "شقة بغرفتي نوم في قرية جميرا الدائرية"],
  },
  {
    name: "viewing_reminder_v1",
    language: "en",
    category: "UTILITY",
    body: "Reminder: your viewing of {{1}} is on {{2}}. Reply here if you need to change the time.",
    examples: ["the 2 bedroom in JVC", "Tuesday 14 October at 10:00"],
  },
  {
    name: "viewing_reminder_v1",
    language: "ar",
    category: "UTILITY",
    body: "تذكير: موعد معاينة {{1}} يوم {{2}}. رد هنا إذا احتجت إلى تغيير الموعد.",
    examples: ["الشقة بغرفتي نوم في قرية جميرا الدائرية", "الثلاثاء 14 أكتوبر الساعة 10:00"],
  },
];

/** The `{{n}}` numbers in a body, in the order they appear. */
export function templateVariables(body: string): number[] {
  return [...body.matchAll(/\{\{\s*(\d+)\s*\}\}/g)].map((match) => Number(match[1]));
}

/**
 * The `components` array for Meta's create-template call.
 * A body with variables carries `example.body_text`; a static body carries none.
 * Throws when the examples don't match the variables, so a bad entry fails in tests, not at Meta.
 */
export function templateComponents(template: Pick<DefaultTemplate, "name" | "body" | "examples">): Array<{
  type: "BODY";
  text: string;
  example?: { body_text: string[][] };
}> {
  const variables = templateVariables(template.body);
  if (!variables.length) return [{ type: "BODY", text: template.body }];
  const distinct = [...new Set(variables)].sort((a, b) => a - b);
  if (distinct.some((value, index) => value !== index + 1)) {
    throw new Error(`${template.name}: variables must be numbered from {{1}} with no gaps`);
  }
  const examples = (template.examples ?? []).map((value) => value.trim());
  if (examples.length !== distinct.length || examples.some((value) => !value)) {
    throw new Error(`${template.name}: needs ${distinct.length} example values`);
  }
  return [{ type: "BODY", text: template.body, example: { body_text: [examples] } }];
}
