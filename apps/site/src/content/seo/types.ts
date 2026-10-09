export type PageStatus = "draft" | "published";
export type SeoKind = "faq" | "compare";

export type Section = { h2: string; paragraphs: string[] };
export type Source = { label: string; href: string };
export type Table = { caption: string; columns: string[]; rows: { label: string; cells: string[] }[] };

export type LocalePage = {
  status: PageStatus;
  title: string;
  description: string;
  h1: string;
  answer: string;
  sections: Section[];
  sources: Source[];
  table?: Table;
  fair?: Section;
};

export type SeoDocument = {
  kind: SeoKind;
  id: string;
  slug: string;
  group: string;
  related: string[];
  compare?: string;
  lastChecked?: string;
  verify: string[];
  en: LocalePage;
  ar: LocalePage;
};

export type HubCopy = {
  status: PageStatus;
  title: string;
  description: string;
  h1: string;
  lede: string;
};

export type HubFile = {
  faq: { en: HubCopy; ar: HubCopy; groups: { id: string; en: string; ar: string }[] };
  compare: { en: HubCopy; ar: HubCopy };
};
