import { createElement, Fragment, type ReactNode } from "react";

/** Emails, phone numbers, licence numbers, URLs and prices read left to right inside Arabic text. */
export function Ltr({ children }: { children?: ReactNode }) {
  return createElement("bdi", { dir: "ltr" }, children);
}

/** Like `fill`, but values can be elements, so a price or number can sit in its own LTR node. */
export function fillNodes(template: string, values: Record<string, ReactNode>): ReactNode[] {
  return template.split(/(\{[a-zA-Z]+\})/).map((part, index) => {
    const key = /^\{([a-zA-Z]+)\}$/.exec(part)?.[1];
    if (key && key in values) return createElement(Fragment, { key: index }, values[key]);
    return part;
  });
}
