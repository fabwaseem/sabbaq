export const CONSENT_KEY = "sabbaq_consent";

export const GA_CONFIG = {
  anonymize_ip: true,
  allow_google_signals: false,
  allow_ad_personalization_signals: false,
} as const;

const GA_ID = /^G-[A-Z0-9]+$/;
const UMAMI_ID = /^[A-Za-z0-9-]+$/;
const PERSONAL = new Set(["name", "phone", "email", "message", "whatsapp", "brokerage"]);
const UTM_KEYS = ["source", "medium", "campaign", "term", "content"] as const;

export type ConsentChoice = "granted" | "denied";
export type AnalyticsParams = Record<string, string | number | undefined>;

export interface UmamiTracker {
  track: (event: string, data?: Record<string, string | number>) => void;
}

declare global {
  interface Window {
    umami?: UmamiTracker;
    gtag?: (...args: unknown[]) => void;
    dataLayer?: unknown[];
    __sabbaqGaConfigured?: boolean;
  }
}

export function readConsent(stored: string | null): ConsentChoice | null {
  return stored === "granted" || stored === "denied" ? stored : null;
}

export function publicAnalytics(): {
  umami: { src: string; websiteId: string } | null;
  gaId: string | null;
} {
  const src = process.env.NEXT_PUBLIC_UMAMI_SRC?.trim() ?? "";
  const websiteId = process.env.NEXT_PUBLIC_UMAMI_WEBSITE_ID?.trim() ?? "";
  const ga = process.env.NEXT_PUBLIC_GA_MEASUREMENT_ID?.trim() ?? "";
  let umamiSrc = "";
  try {
    const url = new URL(src);
    if (url.protocol === "https:") umamiSrc = url.toString();
  } catch {
    umamiSrc = "";
  }
  return {
    umami: umamiSrc && UMAMI_ID.test(websiteId) ? { src: umamiSrc, websiteId } : null,
    gaId: GA_ID.test(ga) ? ga : null,
  };
}

/** Consent Mode v2 defaults to denied until the visitor accepts. */
export function gaBootstrapScript(measurementId: string): string {
  if (!GA_ID.test(measurementId)) throw new Error("Invalid GA measurement id");
  return [
    "window.dataLayer=window.dataLayer||[];",
    "function gtag(){dataLayer.push(arguments);}",
    "window.gtag=gtag;",
    "gtag('consent','default',{'analytics_storage':'denied','ad_storage':'denied','ad_user_data':'denied','ad_personalization':'denied','wait_for_update':500});",
    "gtag('js',new Date());",
    "try{",
    `if(localStorage.getItem('${CONSENT_KEY}')==='granted'){`,
    "gtag('consent','update',{'analytics_storage':'granted'});",
    `gtag('config','${measurementId}',{'anonymize_ip':true,'allow_google_signals':false,'allow_ad_personalization_signals':false});`,
    "window.__sabbaqGaConfigured=true;",
    "}",
    "}catch(e){}",
  ].join("");
}

export function configureGa(measurementId: string) {
  if (typeof window === "undefined" || window.__sabbaqGaConfigured) return;
  window.gtag?.("config", measurementId, GA_CONFIG);
  window.__sabbaqGaConfigured = true;
}

export function updateConsent(choice: ConsentChoice) {
  try {
    localStorage.setItem(CONSENT_KEY, choice);
  } catch {
    /* private mode */
  }
  window.gtag?.("consent", "update", { analytics_storage: choice });
}

export function track(event: string, params?: AnalyticsParams) {
  const data: Record<string, string | number> = {};
  if (params) {
    for (const [key, value] of Object.entries(params)) {
      if (PERSONAL.has(key) || value === undefined || value === "") continue;
      data[key] = value;
    }
  }
  if (typeof window === "undefined") return;
  try {
    window.umami?.track(event, data);
  } catch {
    /* blocked */
  }
  try {
    window.gtag?.("event", event, data);
  } catch {
    /* blocked */
  }
}

export function demoRequestSubmittedParams(input: {
  status: number;
  locale: string;
  agents: string;
  utm?: Record<string, string>;
}): Record<string, string> | null {
  if (input.status !== 201) return null;
  const params: Record<string, string> = { locale: input.locale, agents: input.agents };
  for (const key of UTM_KEYS) {
    const value = input.utm?.[key];
    if (value) params[`utm_${key}`] = value;
  }
  return params;
}
