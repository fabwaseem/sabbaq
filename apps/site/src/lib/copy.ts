import copyJson from "@/content/copy.json";
import overridesJson from "@/content/copy.overrides.json";
import formJson from "@/content/form.copy.json";
import type { Locale } from "./config";

type Dict = Record<string, unknown>;

function tokenize(path: string): Array<string | number> {
  const tokens: Array<string | number> = [];
  const re = /([^[.\]]+)|\[(\d+)\]/g;
  let match: RegExpExecArray | null;
  while ((match = re.exec(path))) {
    if (match[1] !== undefined) tokens.push(match[1]);
    else tokens.push(Number(match[2]));
  }
  return tokens;
}

export function setPath(root: Dict, path: string, value: unknown) {
  const tokens = tokenize(path);
  let cur: unknown = root;
  for (let i = 0; i < tokens.length - 1; i++) {
    const key = tokens[i];
    const next = tokens[i + 1];
    const obj = cur as Dict & unknown[];
    if (obj[key as never] == null) obj[key as never] = (typeof next === "number" ? [] : {}) as never;
    cur = obj[key as never];
  }
  (cur as Dict)[tokens[tokens.length - 1] as never] = value as never;
}

export function getCopy(locale: Locale): Dict {
  const base = structuredClone(copyJson[locale]) as unknown as Dict;
  const over = overridesJson[locale] as Dict;
  for (const [key, value] of Object.entries(over)) {
    if (key.startsWith("_")) continue;
    setPath(base, key, value);
  }
  return base;
}

export function getFormCopy(locale: Locale): Dict {
  return formJson[locale] as unknown as Dict;
}

export function str(copy: Dict, path: string): string {
  const tokens = tokenize(path);
  let cur: unknown = copy;
  for (const token of tokens) cur = (cur as Dict)[token as never];
  return String(cur ?? "");
}
