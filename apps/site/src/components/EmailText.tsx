import { containsEmail, protectEmailText } from "@/lib/email-off";

export function EmailText({ text }: { text: string }) {
  if (!text) return null;
  if (!containsEmail(text)) return text;
  return <span dangerouslySetInnerHTML={{ __html: protectEmailText(text) }} />;
}
