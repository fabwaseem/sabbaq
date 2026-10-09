/** Which approved utility template can stand in for a free-form send outside the 24h window. */
export function templateForOutbound(audience: string, body: string): "lead_assigned_v1" | "sla_alert_v1" | "viewing_confirmed_v1" | null {
  if (audience === "agent") return "lead_assigned_v1";
  if (audience === "manager") return "sla_alert_v1";
  if (audience === "lead" && /viewing is confirmed|تم تأكيد المعاينة/i.test(body)) return "viewing_confirmed_v1";
  return null;
}

export type TemplateRole = "assignment" | "sla" | "nudge" | "viewing_confirmed" | "follow_up" | "viewing_reminder";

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
      return ["viewing_reminder_v1"];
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
  return null;
}

export interface TemplateDetails {
  leadName: string;
  area: string;
  budget: string;
  listing: string;
  agentName: string;
  leadLink: string;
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
      return [leadName, listing, agentName, area, budget];
    case "viewing_reminder_v1":
      return [leadName, agentName, listing];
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
    body: "{{1}} is waiting in the desk. Area: {{2}}. Budget: {{3}}. Open the lead: {{4}}",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "lead_assigned_v2",
    language: "ar",
    category: "UTILITY",
    body: "{{1}} بانتظارك في المكتب. المنطقة: {{2}}. الميزانية: {{3}}. ملف العميل: {{4}}",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "sla_alert_v2",
    language: "en",
    category: "UTILITY",
    body: "{{1}} is still waiting past the response time. Area: {{2}}. Budget: {{3}}. Open the lead: {{4}}",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "sla_alert_v2",
    language: "ar",
    category: "UTILITY",
    body: "{{1}} ما زال بانتظار الرد. المنطقة: {{2}}. الميزانية: {{3}}. ملف العميل: {{4}}",
    example: ["Amina Al Farsi", "JVC", "AED 1500000", SAMPLE_LINK],
  },
  {
    name: "viewing_confirmed_v2",
    language: "en",
    category: "UTILITY",
    body: "{{1}}, your viewing is confirmed. {{2}} has the details for {{3}}.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
  {
    name: "viewing_confirmed_v2",
    language: "ar",
    category: "UTILITY",
    body: "{{1}}، تم تأكيد المعاينة. {{2}} عنده تفاصيل {{3}}.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
  {
    name: "lead_followup_v2",
    language: "en",
    category: "UTILITY",
    body: "{{1}}, {{3}} can continue with {{2}}. Area: {{4}}. Budget: {{5}}.",
    example: ["Amina Al Farsi", "2 bed in Palm Vista Tower", "Layla Hassan", "JVC", "AED 1500000"],
  },
  {
    name: "lead_followup_v2",
    language: "ar",
    category: "UTILITY",
    body: "{{1}}، {{3}} يقدر يكمل معك بخصوص {{2}}. المنطقة: {{4}}. الميزانية: {{5}}.",
    example: ["Amina Al Farsi", "2 bed in Palm Vista Tower", "Layla Hassan", "JVC", "AED 1500000"],
  },
  {
    name: "viewing_reminder_v1",
    language: "en",
    category: "UTILITY",
    body: "{{1}}, this is a reminder for your viewing with {{2}}. Listing: {{3}}.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
  {
    name: "viewing_reminder_v1",
    language: "ar",
    category: "UTILITY",
    body: "{{1}}، هذا تذكير بالمعاينة مع {{2}}. العقار: {{3}}.",
    example: ["Amina Al Farsi", "Layla Hassan", "2 bed in Palm Vista Tower"],
  },
];
