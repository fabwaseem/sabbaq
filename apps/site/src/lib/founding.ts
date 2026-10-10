import { site } from "./config";
import { siteNumbers } from "./site-numbers";

export type FoundingState = {
  /** False when no spots remain or the offer date has passed. Hide the bar, chip and block. */
  open: boolean;
  /** Null when the live count is unknown. Hide the chip; do not invent a number. */
  spotsLeft: number | null;
  total: number;
};

/**
 * Places left. Prefers GET {api}/v1/public/founding `{ spotsLeft }`, cached for an hour.
 * `FOUNDING_SPOTS_TAKEN` (spots taken, not left) is the fallback when that route is absent.
 * Unknown stays null.
 */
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
      /* fall through to the env count */
    }
  }

  const taken = process.env.FOUNDING_SPOTS_TAKEN;
  if (taken != null && taken !== "" && Number.isFinite(Number(taken))) {
    const spotsLeft = Math.max(0, total - Math.floor(Number(taken)));
    return { open: spotsLeft > 0, spotsLeft, total };
  }

  return { open: true, spotsLeft: null, total };
}
