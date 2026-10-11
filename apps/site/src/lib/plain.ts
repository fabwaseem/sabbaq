export function plain(html: string): string {
  return html.replace(/<[^>]+>/g, "");
}
