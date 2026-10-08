import { normalize } from "./language";

/** Used when a workspace has not saved its own list. An empty list turns matching off. */
export const DEFAULT_COMPLAINT_KEYWORDS = [
  "complaint",
  "complain",
  "unhappy",
  "refund",
  "scam",
  "شكوى",
  "اشتكي",
  "غير راضي",
  "نصب",
];

export function escalationUpdate(input: {
  text: string;
  keywords: string[] | null;
  budgetMinAed: number | null;
  budgetMaxAed: number | null;
  vipBudgetAed: number | null;
  already: string | null;
}): { reason: string | null; notify: string | null } {
  const hits: string[] = [];
  const complaint = matchComplaint(input.text, input.keywords);
  if (complaint) hits.push(`complaint: ${complaint}`);
  const ceiling = input.budgetMaxAed ?? input.budgetMinAed;
  if (input.vipBudgetAed != null && input.vipBudgetAed > 0 && ceiling != null && ceiling >= input.vipBudgetAed) {
    hits.push("vip budget");
  }
  const prior = (input.already ?? "")
    .split("; ")
    .map((part) => part.trim())
    .filter(Boolean);
  const fresh = hits.filter((hit) => !prior.includes(hit));
  const reason = [...prior, ...fresh].join("; ") || null;
  return { reason, notify: fresh.length > 0 ? fresh.join("; ") : null };
}

function matchComplaint(text: string, keywords: string[] | null): string | null {
  const list = keywords ?? DEFAULT_COMPLAINT_KEYWORDS;
  const normalized = normalize(text);
  if (!normalized) return null;
  for (const word of list) {
    const key = normalize(word);
    if (key && normalized.includes(key)) return word;
  }
  return null;
}
