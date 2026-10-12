export function decodeXmlEntities(value: string): string;
export function acceptIndexNowUrl(value: string, host: string): boolean;
export function urlsFromSitemap(xml: string, host?: string): string[];
export function indexNowAllowed(host: string, siteIndexing?: string): boolean;
export function indexNowBody(
  urls: string[],
  key?: string,
  host?: string,
): {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};
export function indexNowArgs(
  argv: string[],
  env?: Record<string, string | undefined>,
): {
  dryRun: boolean;
  sitemapUrl: string;
  host: string;
};
