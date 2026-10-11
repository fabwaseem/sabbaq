import { site } from "./config";
import { siteNumbers } from "../../../../content/site/site-numbers";

export type FoundingState = {
  open: boolean;
  spotsLeft: number | null;
  total: number;
};

/** Places left. Unknown stays null so the page does not invent a count. */
export async function loadFounding(now = Date.now()): Promise<FoundingState> {
  const total = siteNumbers.founding.total;
  if (now >= Date.parse(siteNumbers.founding.endsAt)) return { open: false, spotsLeft: 0, total };

  const api = site.apiUrl;
  if (api) {
    try {
      const response = await fetch(`${api}/v1/public/founding`, { next: { revalidate: 3600 } });
      if (response.ok) {
        const body = (await response.json()) as { spotsLeft?: unknown };
        if (typeof body.spotsLeft === "number" && Number.isFinite(body.spotsLeft)) {
          const spotsLeft = Math.max(0, Math.min(total, Math.floor(body.spotsLeft)));
          return { open: spotsLeft > 0, spotsLeft, total };
        }
      }
    } catch {
      /* env fallback */
    }
  }

  const taken = process.env.FOUNDING_SPOTS_TAKEN;
  if (taken != null && taken !== "" && Number.isFinite(Number(taken))) {
    const spotsLeft = Math.max(0, total - Math.floor(Number(taken)));
    return { open: spotsLeft > 0, spotsLeft, total };
  }

  return { open: true, spotsLeft: null, total };
}
