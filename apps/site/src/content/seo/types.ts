export type PageStatus = "draft" | "published";
export type SeoKind = "faq" | "compare";

export type Section = { h2: string; paragraphs: string[]; items?: string[] };
export type Source = { label: string; href: string };
export type Table = { caption: string; columns: string[]; rows: { label: string; cells: string[] }[]; note?: string };
export type FaqItem = { q: string; a: string };
export type PageLink = { label: string; href: string };
export type PageCta = { h2: string; paragraphs: string[]; links: PageLink[] };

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
  /** Short breadcrumb label when the h1 is longer than the trail. */
  crumb?: string;
  /** Hub card title and blurb. Falls back to h1 and answer. */
  cardTitle?: string;
  card?: string;
  /** Replaces the generated last-checked line when the page has a longer note. */
  checkedNote?: string;
  /** Sections rendered before the comparison table. */
  beforeTable?: Section[];
  faqs?: FaqItem[];
  faqHeading?: string;
  links?: PageLink[];
  linksHeading?: string;
  cta?: PageCta;
  sourcesHeading?: string;
  sourcesIntro?: string;
  disclaimer?: string;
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
  dateModified?: string;
  closing?: string;
  links?: { label: string; href: string }[];
};

export type HubFile = {
  faq: { en: HubCopy; ar: HubCopy; groups: { id: string; en: string; ar: string }[] };
  compare: { en: HubCopy; ar: HubCopy };
};
