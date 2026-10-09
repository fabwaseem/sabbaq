import { goLiveMissing, onboardingErrorCode } from "@/lib/onboarding";
import type { FieldError } from "./onboarding-profile";

export type DeskResult<T> = { ok: true; data: T } | { ok: false; error: FieldError };

/** JSON call to the desk proxy that keeps the API's `{ code, field }` instead of throwing English text. */
export async function deskJson<T>(path: string, method: string, body?: unknown): Promise<DeskResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) {
      const record = payload && typeof payload === "object" ? (payload as { field?: unknown; limit?: unknown }) : {};
      return {
        ok: false,
        error: {
          code: onboardingErrorCode(response.status, payload),
          field: typeof record.field === "string" ? record.field : null,
          limit: typeof record.limit === "number" ? record.limit : undefined,
          missing: goLiveMissing(payload),
        },
      };
    }
    return { ok: true, data: payload as T };
  } catch {
    return { ok: false, error: { code: "generic", field: null } };
  }
}
