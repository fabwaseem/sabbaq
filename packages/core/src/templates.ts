/** Which approved utility template can stand in for a free-form send outside the 24h window. */
export function templateForOutbound(audience: string, body: string): "lead_assigned_v1" | "sla_alert_v1" | "viewing_confirmed_v1" | null {
  if (audience === "agent") return "lead_assigned_v1";
  if (audience === "manager") return "sla_alert_v1";
  if (audience === "lead" && /viewing is confirmed|تم تأكيد المعاينة/i.test(body)) return "viewing_confirmed_v1";
  return null;
}

export const DEFAULT_TEMPLATES: Array<{ name: string; language: "en" | "ar"; category: "UTILITY"; body: string }> = [
  { name: "lead_assigned_v1", language: "en", category: "UTILITY", body: "A new lead is waiting in the desk." },
  { name: "lead_assigned_v1", language: "ar", category: "UTILITY", body: "هناك عميل جديد بانتظارك في المكتب." },
  { name: "sla_alert_v1", language: "en", category: "UTILITY", body: "A lead is waiting past the response time." },
  { name: "sla_alert_v1", language: "ar", category: "UTILITY", body: "هناك عميل تجاوز وقت الرد." },
  { name: "viewing_confirmed_v1", language: "en", category: "UTILITY", body: "Your viewing is confirmed. The chat has the time." },
  { name: "viewing_confirmed_v1", language: "ar", category: "UTILITY", body: "تم تأكيد المعاينة. تفاصيل الموعد في المحادثة." },
];
