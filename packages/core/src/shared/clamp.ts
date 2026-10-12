export function clampTitle(title: string, max: number): string {
  const chars = Array.from(title);
  if (chars.length <= max) return title;
  return `${chars.slice(0, Math.max(0, max - 1)).join("")}…`;
}
