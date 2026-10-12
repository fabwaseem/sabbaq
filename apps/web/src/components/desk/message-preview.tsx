import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

const TOKEN = /(\d{1,2}:\d{2}(?::\d{2})?)|([+]?\d[\d,]*(?:\.\d+)?)/g;

/**
 * dir=auto follows the message's own first strong character, so the ellipsis
 * sits at the end of that direction. Times and numbers stay in an LTR isolate
 * and are not split into "00:" by the surrounding Arabic.
 */
export function MessagePreview({ text, className }: { text: string; className?: string }) {
  const nodes: ReactNode[] = [];
  let last = 0;
  for (const match of text.matchAll(TOKEN)) {
    const index = match.index ?? 0;
    if (index > last) nodes.push(text.slice(last, index));
    nodes.push(
      <bdi key={index} dir="ltr">
        {match[0]}
      </bdi>,
    );
    last = index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return (
    <span dir="auto" className={cn("sb-preview", className)}>
      {nodes}
    </span>
  );
}
