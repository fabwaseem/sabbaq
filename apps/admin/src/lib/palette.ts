export function isPaletteShortcut(event: { key: string; metaKey: boolean; ctrlKey: boolean; altKey: boolean }): boolean {
  if (event.altKey) return false;
  return event.key.toLowerCase() === "k" && (event.metaKey || event.ctrlKey);
}
