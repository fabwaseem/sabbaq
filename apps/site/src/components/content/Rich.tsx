import { Fragment, type ReactNode } from "react";
import { allowHref } from "@/lib/config";
import { mailtoLink } from "@/lib/email-off";
import { AppLink } from "../chrome/AppLink";

const ALLOWED = new Set(["b", "em", "br", "sup", "bdi", "a", "span"]);

function safeHref(href: string): string | null {
  if (href.startsWith("/") && !href.startsWith("//")) return href;
  try {
    const url = new URL(href);
    if (url.protocol === "https:") return url.toString();
    if (url.protocol === "mailto:" && /^[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}$/.test(url.pathname)) {
      return `mailto:${url.pathname}`;
    }
  } catch {
    return null;
  }
  return null;
}

function attrs(raw: string, tag: string): Record<string, string> | null {
  const props: Record<string, string> = {};
  const re = /([a-zA-Z_:][-a-zA-Z0-9_:.]*)\s*=\s*"([^"]*)"/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(raw))) props[match[1].toLowerCase()] = match[2];
  if (tag === "bdi") {
    if (props.dir && props.dir !== "ltr" && props.dir !== "rtl") return null;
    return { dir: props.dir ?? "" };
  }
  if (tag === "a") {
    const href = props.href ? safeHref(props.href) : null;
    if (!href || !allowHref(href)) return null;
    return { href };
  }
  if (tag === "span") {
    if (props.class !== "tel-out" && props.class !== "soon") return null;
    return { className: props.class };
  }
  if (Object.keys(props).length) return null;
  return {};
}

function textOf(nodes: ReactNode[]): string {
  return nodes.map((node) => (typeof node === "string" ? node : "")).join("");
}

function element(tag: string, props: Record<string, string>, children: ReactNode[], key: number): ReactNode {
  if (tag === "b") return <b key={key}>{children}</b>;
  if (tag === "em") return <em key={key}>{children}</em>;
  if (tag === "sup") return <sup key={key}>{children}</sup>;
  if (tag === "bdi") return <bdi key={key} dir={props.dir === "rtl" ? "rtl" : "ltr"}>{children}</bdi>;
  if (tag === "a" && props.href.startsWith("mailto:")) {
    const email = props.href.slice("mailto:".length);
    return <span key={key} dangerouslySetInnerHTML={{ __html: mailtoLink(email, textOf(children) || email) }} />;
  }
  if (tag === "a") return <AppLink key={key} href={props.href}>{children}</AppLink>;
  if (tag === "span") return <span key={key} className={props.className}>{children}</span>;
  return <Fragment key={key}>{children}</Fragment>;
}

const EMAIL = /([A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,})/g;

function pushText(out: ReactNode[], text: string, key: { n: number }) {
  EMAIL.lastIndex = 0;
  let last = 0;
  let match: RegExpExecArray | null;
  let found = false;
  while ((match = EMAIL.exec(text))) {
    found = true;
    if (match.index > last) out.push(text.slice(last, match.index));
    out.push(<span key={key.n++} dangerouslySetInnerHTML={{ __html: mailtoLink(match[1]) }} />);
    last = match.index + match[0].length;
  }
  if (!found) out.push(text);
  else if (last < text.length) out.push(text.slice(last));
}

/** Drop the unreleased-feature badge at render time. The source string stays for the copy hash. */
export function stripSoon(html: string): string {
  return html.replace(/<span class="soon">[\s\S]*?<\/span>/gi, "").replace(/[ \t]{2,}/g, " ").trim();
}

export function parseRich(html: string): ReactNode[] {
  const key = { n: 0 };
  return parse(html, key);
}

function parse(input: string, key: { n: number }): ReactNode[] {
  const out: ReactNode[] = [];
  let i = 0;
  while (i < input.length) {
    const lt = input.indexOf("<", i);
    if (lt === -1) {
      if (i < input.length) pushText(out, input.slice(i), key);
      break;
    }
    if (lt > i) pushText(out, input.slice(i, lt), key);
    const rest = input.slice(lt);
    if (/^<br\s*\/?>/i.test(rest)) {
      const end = rest.indexOf(">");
      out.push(<br key={key.n++} />);
      i = lt + end + 1;
      continue;
    }
    const open = /^<([a-zA-Z]+)(\s[^>]*)?>/.exec(rest);
    if (!open) {
      out.push(input[lt]);
      i = lt + 1;
      continue;
    }
    const tag = open[1].toLowerCase();
    const full = open[0];
    if (!ALLOWED.has(tag)) {
      out.push(full);
      i = lt + full.length;
      continue;
    }
    const closeAt = input.toLowerCase().indexOf(`</${tag}>`, lt + full.length);
    if (closeAt === -1) {
      out.push(full);
      i = lt + full.length;
      continue;
    }
    const inner = input.slice(lt + full.length, closeAt);
    const props = attrs(open[2] ?? "", tag);
    const children = parse(inner, key);
    if (props) out.push(element(tag, props, children, key.n++));
    else out.push(...children);
    i = closeAt + tag.length + 3;
  }
  return out;
}

export function Rich({ html }: { html: string }) {
  return <>{parseRich(html)}</>;
}

export function plain(html: string): string {
  return html.replace(/<[^>]+>/g, "");
}
