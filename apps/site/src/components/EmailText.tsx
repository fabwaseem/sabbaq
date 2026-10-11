import { containsEmail, protectEmailText } from "@/lib/email-off";

/** Renders copy that may include an email without letting Cloudflare rewrite it. */
export function EmailText({ text }: { text: string }) {
  if (!containsEmail(text)) return text;
  return <span dangerouslySetInnerHTML={{ __html: protectEmailText(text) }} />;
}
