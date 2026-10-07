/** Short workspace name used in the assistant label. Messages stay the brokerage's. */
export function shortBrokerage(name: string): string {
  const trimmed = name.trim();
  const short = trimmed.replace(/\s+(properties|real estate|realty|brokerage|group)$/i, "").trim();
  return short || trimmed || "Brokerage";
}

export function assistantLabel(name: string, arabic: boolean): string {
  const short = shortBrokerage(name);
  return arabic ? `مساعد ${short}` : `${short} assistant`;
}

export function agentLabel(name: string, arabic: boolean): string {
  return arabic ? `${name} · وكيل` : `${name} · agent`;
}

export function workspaceInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter((part) => /[A-Za-z\u0600-\u06FF]/.test(part[0] ?? ""));
  if (parts.length >= 2) return (parts[0][0] + parts[1][0]).toUpperCase();
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return "SB";
}

export function leadInitials(name: string | null, phone: string): string {
  if (name) {
    const parts = name.trim().split(/\s+/).filter(Boolean);
    const letters = parts.map((part) => part[0]).filter((char) => /[A-Za-z\u0600-\u06FF]/.test(char));
    if (letters.length >= 2) return (letters[0] + letters[1]).toUpperCase();
    if (letters.length === 1) return letters[0].toUpperCase();
  }
  const digits = phone.replace(/\D/g, "");
  return digits.slice(-2) || "•";
}
