/** Email forwarding is every sentence but the last. Click-to-chat is the last sentence. */
export function splitPortalRoutes(body: string): { email: string; chat: string } {
  const sentences = body
    .split(/(?<=\.)\s+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (sentences.length < 2) return { email: body, chat: "" };
  return {
    email: sentences.slice(0, -1).join(" "),
    chat: sentences[sentences.length - 1] ?? "",
  };
}
