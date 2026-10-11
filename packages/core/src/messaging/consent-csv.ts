import { csvLine } from "../listings/csv";

export interface ConsentExportRecord {
  createdAt: Date;
  phone: string;
  purpose: string;
  action: string;
  source: string;
  language: string | null;
  conversationId: string | null;
}

const HEADERS = ["created_at", "phone", "purpose", "action", "source", "language", "conversation_id"];

export function consentCsv(rows: ConsentExportRecord[]): string {
  const lines = [csvLine(HEADERS)];
  for (const row of rows) {
    lines.push(
      csvLine([
        row.createdAt.toISOString(),
        row.phone,
        row.purpose,
        row.action,
        row.source,
        row.language ?? "",
        row.conversationId ?? "",
      ]),
    );
  }
  return `${lines.join("\n")}\n`;
}
