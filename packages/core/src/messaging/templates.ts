/** Which approved utility template can stand in for a free-form send outside the 24h window. */
export function templateForOutbound(audience: string, body: string): "lead_assigned_v1" | "sla_alert_v1" | "viewing_confirmed_v1" | null {
  if (audience === "agent") return "lead_assigned_v1";
  if (audience === "manager") return "sla_alert_v1";
  if (audience === "lead" && /viewing is confirmed|تم تأكيد المعاينة/i.test(body)) return "viewing_confirmed_v1";
  return null;
}

export type TemplateRole = "assignment" | "sla" | "nudge" | "viewing_confirmed" | "follow_up" | "viewing_reminder" | "portal_intro";

/** Prefer the variable template, then the approved static one. */
export function closedWindowTemplates(role: TemplateRole): string[] {
  switch (role) {
    case "assignment":
      return ["lead_assigned_v2", "lead_assigned_v1"];
    case "sla":
    case "nudge":
      return ["sla_alert_v2", "sla_alert_v1"];
    case "viewing_confirmed":
      return ["viewing_confirmed_v2", "viewing_confirmed_v1"];
    case "follow_up":
      return ["lead_followup_v2"];
    case "viewing_reminder":
      return ["viewing_reminder_v2"];
    case "portal_intro":
      return ["portal_lead_intro_v1"];
  }
}

/**
 * What a closed-window send is allowed to become.
 * Free-form lead text has no role and must not call Meta.
 */
export function roleForClosedWindow(audience: string, body: string): TemplateRole | null {
  if (audience === "agent") return "assignment";
  if (audience === "manager") return "sla";
  if (/viewing is confirmed|تم تأكيد المعاينة/i.test(body)) return "viewing_confirmed";
  if (/viewing reminder|تذكير بالمعاينة/i.test(body)) return "viewing_reminder";
  if (/\b(follow[- ]?up|nudge)\b|متابعة/i.test(body)) return "follow_up";
  if (/enquiry about|لاستفساركم/.test(body)) return "portal_intro";
  return null;
}

export interface TemplateDetails {
  leadName: string;
  area: string;
  budget: string;
  listing: string;
  agentName: string;
  leadLink: string;
  /** Viewing date and time, such as "Saturday at 11:00 GST". */
  when?: string;
  /** Portal name for portal_lead_intro_v1, such as "Property Finder". */
  portal?: string;
  language: "en" | "ar";
}

/** Real values only. A missing fact is an honest phrase, never a bracket or {{n}}. */
export function templateParams(name: string, details: TemplateDetails): string[] {
  const leadName = realDetail(details.leadName, details.language);
  const area = realDetail(details.area, details.language);
  const budget = realDetail(details.budget, details.language);
  const listing = realDetail(details.listing, details.language);
  const agentName = realDetail(details.agentName, details.language);
  const leadLink = realDetail(details.leadLink, details.language);
  switch (name) {
    case "lead_assigned_v2":
    case "sla_alert_v2":
      return [leadName, area, budget, leadLink];
    case "viewing_confirmed_v2":
      return [leadName, agentName, listing];
    case "lead_followup_v2":
      return [leadName, agentName, listing, area, budget];
    case "viewing_reminder_v2":
      return [leadName, agentName, listing, realDetail(details.when, details.language)];
    case "portal_lead_intro_v1":
      return [listing, realDetail(details.portal, details.language)];
    default:
      return [];
  }
}

export function templateBody(name: string, language: "en" | "ar"): string | null {
  return DEFAULT_TEMPLATES.find((row) => row.name === name && row.language === language)?.body ?? null;
}

export function fillTemplate(body: string, params: string[]): string {
  return params.reduce((text, value, index) => text.split(`{{${index + 1}}}`).join(value), body);
}

/** Meta body limit. Error 2388299 also rejects a variable at either end, a gap or reorder, or two variables with nothing but space between them. */
const TEMPLATE_BODY_LIMIT = 1024;

/**
 * Why a utility body would be rejected. Empty means it satisfies the rules.
 * Checked for every DEFAULT_TEMPLATES row so a later edit cannot regress.
 */
export function templateFormatIssues(template: UtilityTemplate): string[] {
  const issues: string[] = [];
  const body = template.body.trim();
  if (!body) issues.push("empty body");
  if (template.body.length > TEMPLATE_BODY_LIMIT) {
    issues.push(`body is ${template.body.length} characters, limit is ${TEMPLATE_BODY_LIMIT}`);
  }
  if (/^\{\{\d+\}\}/.test(body)) issues.push("starts with a variable");
  if (/\{\{\d+\}\}$/.test(body)) issues.push("ends with a variable");
  if (/\}\}\s*\{\{/.test(body)) issues.push("adjacent variables");
  const numbers = [...body.matchAll(/\{\{(\d+)\}\}/g)].map((match) => Number(match[1]));
  if (numbers.some((value, index) => value !== index + 1)) issues.push("variables are not numbered 1..n in order");
  const words = body
    .replace(/\{\{\d+\}\}/g, " ")
    .split(/\s+/)
    .filter((word) => word && !/^[.,:;!?،]+$/.test(word));
  if (numbers.length > 0 && words.length < numbers.length * 2) {
    issues.push("not enough fixed text for the number of variables");
  }
  if ((template.example?.length ?? 0) !== numbers.length) issues.push("example count does not match variables");
  return issues;
}

export function realDetail(value: string | null | undefined, language: "en" | "ar"): string {
  const trimmed = (value ?? "").replace(/[\r\n\t]+/g, " ").trim();
  if (!trimmed || trimmed === "—" || /\{\{/.test(trimmed) || /\[[^\]]+\]/.test(trimmed)) {
    return language === "ar" ? "لم يُذكر" : "Not shared yet";
  }
  return trimmed;
}

export interface UtilityTemplate {
  name: string;
  language: "en" | "ar";
  category: "UTILITY";
  body: string;
  /** Sample values Meta requires when the body has variables. Not sent to a lead. */
  example?: string[];
}

const SAMPLE_LINK = "https://app.getsabbaq.com/leads/example";

export const DEFAULT_TEMPLATES: UtilityTemplate[] = [
  { name: "lead_assigned_v1", language: "en", category: "UTILITY", body: "A new lead is waiting in the desk." },
  { name: "lead_assigned_v1", language: "ar", category: "UTILITY", body: "هناك عميل جديد بانتظارك في المكتب." },
  { name: "sla_alert_v1", language: "en", category: "UTILITY", body: "A lead is waiting past the response time." },
  { name: "sla_alert_v1", language: "ar", category: "UTILITY", body: "هناك عميل تجاوز وقت الرد." },
  { name: "viewing_confirmed_v1", language: "en", category: "UTILITY", body: "Your viewing is confirmed. The chat has the time." },
  { name: "viewing_confirmed_v1", language: "ar", category: "UTILITY", body: "تم تأكيد المعاينة. تفاصيل الموعد في المحادثة." },
  {
    name: "lead_assigned_v2",
    language: "en",
    category: "UTILITY",
    body: "A new lead, {{1}}, is waiting in the desk. The area is {{2}} and the budget is {{3}}. The link is {{4}}. Open it in the desk.",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "lead_assigned_v2",
    language: "ar",
    category: "UTILITY",
    body: "عميل جديد، {{1}}، بانتظاركم في لوحة المتابعة. المنطقة هي {{2}} والميزانية هي {{3}}. الرابط هو {{4}}. افتحوه في لوحة المتابعة.",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "sla_alert_v2",
    language: "en",
    category: "UTILITY",
    body: "The lead {{1}} is still waiting past the response time. The area is {{2}} and the budget is {{3}}. The link is {{4}}. Open it in the desk.",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "sla_alert_v2",
    language: "ar",
    category: "UTILITY",
    body: "العميل {{1}} ما زال بانتظار الرد. المنطقة هي {{2}} والميزانية هي {{3}}. الرابط هو {{4}}. افتحوه في لوحة المتابعة.",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "viewing_confirmed_v2",
    language: "en",
    category: "UTILITY",
    body: "Hello {{1}}, your viewing is confirmed. Agent {{2}} has the details for {{3}}. Reply here if you need anything.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
  {
    name: "viewing_confirmed_v2",
    language: "ar",
    category: "UTILITY",
    body: "مرحباً {{1}}، تم تأكيد المعاينة. لدى الوكيل {{2}} تفاصيل العقار {{3}}. ردّوا هنا إذا احتجتم أي شيء.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
  {
    name: "lead_followup_v2",
    language: "en",
    category: "UTILITY",
    body: "Hello {{1}}, your agent {{2}} can continue with the listing {{3}}. The area is {{4}} and the budget is {{5}}. Reply here if you need anything.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower", "JVC", "AED 1500000"],
  },
  {
    name: "lead_followup_v2",
    language: "ar",
    category: "UTILITY",
    body: "مرحباً {{1}}، يستطيع الوكيل {{2}} متابعة العقار {{3}} معكم. المنطقة هي {{4}} والميزانية هي {{5}}. ردّوا هنا إذا احتجتم أي شيء.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower", "JVC", "AED 1500000"],
  },
  {
    name: "viewing_reminder_v2",
    language: "en",
    category: "UTILITY",
    body: "Hello {{1}}, this is a reminder for your viewing with {{2}}. The listing is {{3}} and the time is {{4}}. Reply here if you need anything.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower", "Saturday at 11:00 GST"],
  },
  {
    name: "viewing_reminder_v2",
    language: "ar",
    category: "UTILITY",
    body: "مرحباً {{1}}، هذا تذكير بالمعاينة مع {{2}}. العقار هو {{3}} والموعد هو {{4}}. ردّوا هنا إذا احتجتم أي شيء.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower", "السبت الساعة 11:00 صباحاً"],
  },
  {
    name: "portal_lead_intro_v1",
    language: "en",
    category: "UTILITY",
    body: "Thanks for your enquiry about {{1}} on {{2}}. Reply here and we will help.",
    example: ["2 bed in Marina Gate", "Property Finder"],
  },
  {
    name: "portal_lead_intro_v1",
    language: "ar",
    category: "UTILITY",
    body: "شكراً لاستفساركم عن {{1}} على {{2}}. ردّوا هنا وسنساعدكم.",
    example: ["شقة في مارينا جيت", "Property Finder"],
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
export function templateComponents(template: Pick<UtilityTemplate, "name" | "body" | "example">): Array<{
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
  const examples = (template.example ?? []).map((value) => value.trim());
  if (examples.length !== distinct.length || examples.some((value) => !value)) {
    throw new Error(`${template.name}: needs ${distinct.length} example values`);
  }
  return [{ type: "BODY", text: template.body, example: { body_text: [examples] } }];
}
