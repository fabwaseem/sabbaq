import { apiErrorRecord, apiErrorText, goLiveMissing, onboardingErrorCode, signupDetail } from "@/lib/onboarding";
import type { FieldError } from "./onboarding-profile";

export type DeskResult<T> = { ok: true; data: T } | { ok: false; error: FieldError };

async function deskResult<T>(response: Response): Promise<DeskResult<T>> {
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    const record = apiErrorRecord(payload);
    const code = onboardingErrorCode(response.status, record);
    const message = apiErrorText(record.message);
    return {
      ok: false,
      error: {
        code,
        field: typeof record.field === "string" ? record.field : null,
        limit: typeof record.limit === "number" ? record.limit : undefined,
        missing: goLiveMissing(record),
        detail: signupDetail(code, message) ?? undefined,
        message: code === "generic" ? message : undefined,
      },
    };
  }
  return { ok: true, data: payload as T };
}

/** JSON call to the desk proxy that keeps the API's `{ code, field }` instead of throwing English text. */
export async function deskJson<T>(path: string, method: string, body?: unknown): Promise<DeskResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      cache: "no-store",
      headers: body === undefined ? undefined : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    return await deskResult<T>(response);
  } catch {
    return { ok: false, error: { code: "generic", field: null } };
  }
}

/** Raw file bytes as the body. The API reads the type from the bytes, so the header is always generic. */
export async function deskUpload<T>(path: string, file: File): Promise<DeskResult<T>> {
  try {
    const response = await fetch(path, {
      method: "POST",
      cache: "no-store",
      headers: { "content-type": "application/octet-stream" },
      body: file,
    });
    return await deskResult<T>(response);
  } catch {
    return { ok: false, error: { code: "generic", field: null } };
  }
}
