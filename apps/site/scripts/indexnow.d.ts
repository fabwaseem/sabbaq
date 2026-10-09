export function urlsFromSitemap(xml: string): string[];
export function indexNowBody(urls: string[]): {
  host: string;
  key: string;
  keyLocation: string;
  urlList: string[];
};
