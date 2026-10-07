export const LEAD_STATUS_ORDER = [
  "new",
  "qualifying",
  "qualified",
  "handed_off",
  "viewing_booked",
  "lost",
] as const;

const LABELS: Record<string, string> = {
  new: "New",
  qualifying: "Qualifying",
  qualified: "Qualified",
  handed_off: "Handed off",
  viewing_booked: "Viewing booked",
  lost: "Lost",
};

export function leadStatusLabel(status: string): string {
  const known = LABELS[status];
  if (known) return known;
  const words = status.replace(/[_-]+/g, " ").trim();
  if (!words) return status;
  return words.replace(/\b\w/g, (letter) => letter.toUpperCase());
}
