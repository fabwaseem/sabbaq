import type { Locale } from "@/lib/config";
import { mailtoLink } from "@/lib/email-off";
import { LEGAL_MARKDOWN } from "./legal-sources";

/**
 * The approved pages say "effective on publication". CI build clocks move, so the
 * published date is fixed rather than read from `new Date()` at build time.
 */
export const LEGAL_EFFECTIVE = "2026-10-11";

export const LEGAL_KINDS = ["privacy", "terms", "refund", "dpa", "cookies"] as const;
export type LegalKind = (typeof LEGAL_KINDS)[number];

const INTERNAL = new Set(["privacy", "terms", "refund", "dpa", "cookies", "pricing"]);

export interface LegalFrontMatter {
  title: string;
  slug: string;
  lang: string;
  dir: "ltr" | "rtl";
  version: string;
  effective: string;
}

export interface LegalTocItem {
  id: string;
  text: string;
}

export interface LegalDocument {
  kind: LegalKind;
  locale: Locale;
  title: string;
  description: string;
  version: string;
  /** Resolved publication date (YYYY-MM-DD). */
  effective: string;
  dir: "ltr" | "rtl";
  html: string;
  toc: LegalTocItem[];
}

function escapeHtml(value: string): string {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

function inline(source: string, locale: Locale): string {
  let html = escapeHtml(source);
  html = html.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  html = html.replace(/\(\/([a-z0-9-]+)\)/g, (full, path: string) => {
    if (!INTERNAL.has(path)) return full;
    return `(<a href="/${locale}/${path}">/${path}</a>)`;
  });
  html = html.replace(
    /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g,
    (email) => mailtoLink(email),
  );
  return html;
}

function headingId(text: string, used: Set<string>): string {
  const plain = text.replace(/\*\*/g, "").replace(/\[([^\]]+)\]\([^)]+\)/g, "$1");
  let id = plain
    .trim()
    .toLowerCase()
    .replace(/[^\p{Letter}\p{Number}\s-]/gu, "")
    .trim()
    .replace(/\s+/g, "-");
  if (!id) id = "section";
  let unique = id;
  let n = 2;
  while (used.has(unique)) unique = `${id}-${n++}`;
  used.add(unique);
  return unique;
}

function cells(line: string): string[] {
  const parts = line.trim().replace(/^\|/, "").replace(/\|$/, "").split("|");
  return parts.map((cell) => cell.trim());
}

function isSeparator(line: string): boolean {
  return /^\|?[\s|:-]+\|?$/.test(line.trim()) && line.includes("-");
}

interface RenderedLegal {
  html: string;
  toc: LegalTocItem[];
}

function bullet(line: string): { depth: number; text: string } | null {
  const match = line.match(/^(\s*)- (.+)$/);
  if (!match) return null;
  return { depth: Math.floor(match[1].length / 2), text: match[2] };
}

function renderList(items: Array<{ depth: number; text: string }>, locale: Locale, start = 0, depth = 0): { html: string; next: number } {
  const lis: string[] = [];
  let i = start;
  while (i < items.length && items[i].depth === depth) {
    const text = inline(items[i].text, locale);
    i += 1;
    let nested = "";
    if (i < items.length && items[i].depth > depth) {
      const child = renderList(items, locale, i, items[i].depth);
      nested = child.html;
      i = child.next;
    }
    lis.push(`<li>${text}${nested}</li>`);
  }
  return { html: `<ul>${lis.join("")}</ul>`, next: i };
}

/** Headings, lists, tables, and the approved anchor tags. Wording is not rewritten. */
export function renderLegalMarkdown(body: string, locale: Locale): RenderedLegal {
  const lines = body.replace(/\r\n/g, "\n").split("\n");
  const used = new Set<string>();
  const blocks: string[] = [];
  const toc: LegalTocItem[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? "";
    const trimmed = line.trim();
    if (!trimmed) {
      i += 1;
      continue;
    }

    if (/^(-{3,}|\*{3,})$/.test(trimmed)) {
      blocks.push("<hr />");
      i += 1;
      continue;
    }

    const anchor = trimmed.match(/^<a id="([a-z0-9-]+)"><\/a>$/);
    if (anchor) {
      used.add(anchor[1]);
      blocks.push(`<a id="${anchor[1]}"></a>`);
      i += 1;
      continue;
    }

    const heading = trimmed.match(/^(#{1,3})\s+(.+)$/);
    if (heading) {
      const level = heading[1].length;
      const id = headingId(heading[2], used);
      const text = heading[2].replace(/\*\*/g, "");
      if (level === 2) toc.push({ id, text });
      blocks.push(`<h${level} id="${id}">${inline(heading[2], locale)}</h${level}>`);
      i += 1;
      continue;
    }

    if (trimmed.startsWith("|")) {
      const rows: string[][] = [];
      while (i < lines.length && (lines[i] ?? "").trim().startsWith("|")) {
        const row = (lines[i] ?? "").trim();
        if (!isSeparator(row)) rows.push(cells(row));
        i += 1;
      }
      if (rows.length) {
        const [head, ...rest] = rows;
        const headHtml = (head ?? []).map((cell) => `<th>${inline(cell, locale)}</th>`).join("");
        const bodyHtml = rest
          .map((row) => `<tr>${row.map((cell) => `<td>${inline(cell, locale)}</td>`).join("")}</tr>`)
          .join("");
        blocks.push(`<div class="table-wrap"><table><thead><tr>${headHtml}</tr></thead><tbody>${bodyHtml}</tbody></table></div>`);
      }
      continue;
    }

    if (bullet(line)) {
      const items: Array<{ depth: number; text: string }> = [];
      while (i < lines.length) {
        const item = bullet(lines[i] ?? "");
        if (!item) {
          if ((lines[i] ?? "").trim() === "") {
            const ahead = lines.slice(i + 1).find((next) => next.trim());
            if (ahead && bullet(ahead)) {
              i += 1;
              continue;
            }
          }
          break;
        }
        items.push(item);
        i += 1;
      }
      blocks.push(renderList(items, locale).html);
      continue;
    }

    const paragraph: string[] = [trimmed];
    i += 1;
    while (i < lines.length) {
      const next = (lines[i] ?? "").trim();
      if (!next || next.startsWith("#") || next.startsWith("|") || next.startsWith("- ") || next.startsWith("<a id=") || /^(-{3,}|\*{3,})$/.test(next)) break;
      paragraph.push(next);
      i += 1;
    }
    blocks.push(`<p>${inline(paragraph.join(" "), locale)}</p>`);
  }

  return { html: blocks.join("\n"), toc };
}

export function splitFrontMatter(raw: string): { fields: Record<string, string>; body: string } {
  const text = raw.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!text.startsWith("---\n")) return { fields: {}, body: text };
  const end = text.indexOf("\n---", 4);
  if (end < 0) return { fields: {}, body: text };
  const fields: Record<string, string> = {};
  for (const line of text.slice(4, end).split("\n")) {
    const match = line.match(/^([A-Za-z0-9_-]+):\s*(.*)$/);
    if (!match) continue;
    let value = match[2].trim();
    if ((value.startsWith('"') && value.endsWith('"')) || (value.startsWith("'") && value.endsWith("'"))) {
      value = value.slice(1, -1);
    }
    fields[match[1]] = value;
  }
  return { fields, body: text.slice(end + 4).replace(/^\n/, "") };
}

function describe(body: string): string {
  for (const line of body.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#") || trimmed.startsWith("|") || trimmed.startsWith("<")) continue;
    if (/^(Version |الإصدار )/u.test(trimmed)) continue;
    const text = trimmed.replace(/^- /, "").replace(/\*\*/g, "");
    if (text.length < 40) continue;
    return text.length > 160 ? `${text.slice(0, 157).trimEnd()}…` : text;
  }
  return "";
}

const cache = new Map<string, LegalDocument>();

export function loadLegal(kind: LegalKind, locale: Locale): LegalDocument {
  const key = `${kind}:${locale}`;
  const cached = cache.get(key);
  if (cached) return cached;
  const { fields, body } = splitFrontMatter(LEGAL_MARKDOWN[kind][locale]);
  const rendered = renderLegalMarkdown(body, locale);
  const doc: LegalDocument = {
    kind,
    locale,
    title: fields.title || kind,
    description: describe(body),
    version: fields.version || "1.0",
    effective: fields.effective === "on publication" || !fields.effective ? LEGAL_EFFECTIVE : fields.effective,
    dir: fields.dir === "rtl" ? "rtl" : "ltr",
    html: rendered.html,
    toc: rendered.toc,
  };
  cache.set(key, doc);
  return doc;
}
