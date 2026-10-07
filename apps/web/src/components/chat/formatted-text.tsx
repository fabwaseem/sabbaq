import { Fragment, type ReactNode } from "react";
import { westernDigits } from "@/lib/digits";
import { splitIsolates } from "@/lib/isolate-runs";

/** Bare http(s) and www links. Customer text is rendered as React children, never as HTML. */
const LINK = /(https?:\/\/[^\s<]+|www\.[^\s<]+)/gi;

/**
 * WhatsApp-style emphasis, adapted from Banowi's chat formatter.
 * `*bold*`, `_italic_`, and `~strike~` are the marks the phone already uses.
 */
export function FormattedText({ text }: { text: string }) {
  return <>{renderInline(westernDigits(text))}</>;
}

function renderInline(value: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  const pattern = /(\*[^*\n]+\*|_[^_\n]+_|~[^~\n]+~)/g;
  let last = 0;
  let index = 0;
  for (const match of value.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) nodes.push(...renderPlain(value.slice(last, start), `t-${index}`));
    const token = match[0];
    const inner = token.slice(1, -1);
    const key = `m-${index}`;
    if (token.startsWith("*")) nodes.push(<strong key={key}>{inner}</strong>);
    else if (token.startsWith("_")) nodes.push(<em key={key}>{inner}</em>);
    else nodes.push(<s key={key}>{inner}</s>);
    last = start + token.length;
    index += 1;
  }
  if (last < value.length) nodes.push(...renderPlain(value.slice(last), `t-end-${index}`));
  return nodes;
}

function renderPlain(value: string, keyPrefix: string): ReactNode[] {
  const nodes: ReactNode[] = [];
  splitIsolates(value).forEach((piece, index) => {
    if (piece.kind === "text") {
      nodes.push(...linkify(piece.text, `${keyPrefix}-t${index}`));
      return;
    }
    nodes.push(
      <bdi
        key={`${keyPrefix}-b${index}`}
        className={piece.nowrap ? "whitespace-nowrap" : "whitespace-pre-wrap [overflow-wrap:anywhere]"}
      >
        {piece.text}
      </bdi>,
    );
  });
  return nodes;
}

function linkify(value: string, keyPrefix: string): ReactNode[] {
  const parts = value.split(LINK);
  return parts.map((part, index) => {
    if (index % 2 === 0) return <Fragment key={`${keyPrefix}-${index}`}>{part}</Fragment>;
    const href = part.startsWith("www.") ? `https://${part}` : part;
    return (
      <a key={`${keyPrefix}-${index}`} href={href} target="_blank" rel="noreferrer noopener" className="text-accent-text underline">
        {part}
      </a>
    );
  });
}
