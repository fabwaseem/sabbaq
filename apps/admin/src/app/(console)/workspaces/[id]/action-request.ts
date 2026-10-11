/** Fields the workspace form posts. Hidden inputs, so the clicked button is not the action. */
export function workspaceActionRequest(
  origin: string,
  formData: FormData,
): { id: string; action: string; url: string; body: Record<string, string | number> } | null {
  const id = String(formData.get("id") ?? "").trim();
  const action = String(formData.get("action") ?? "").trim();
  if (!id || !action) return null;
  const body: Record<string, string | number> = {};
  if (action === "founding") body.founding = String(formData.get("founding") ?? "");
  if (action === "trial") body.days = Number(formData.get("days") ?? 0);
  if (action === "plan") {
    body.plan = String(formData.get("plan") ?? "");
    body.paidUntil = String(formData.get("paidUntil") ?? "");
  }
  if (action === "mode") body.mode = String(formData.get("mode") ?? "");
  if (action === "credits") {
    body.amountUsd = Number(formData.get("amountUsd") ?? 0);
    body.reason = String(formData.get("reason") ?? "");
  }
  if (action === "onboarding/reset") body.step = String(formData.get("step") ?? "");
  if (action === "notes") body.body = String(formData.get("body") ?? "");
  if (action === "tags") body.tag = String(formData.get("tag") ?? "");
  if (action === "delete") body.confirmSlug = String(formData.get("confirmSlug") ?? "");
  return {
    id,
    action,
    url: `${origin}/v1/admin/workspaces/${encodeURIComponent(id)}/${action}`,
    body,
  };
}

/** What the workspace page shows when the API refuses the action. */
export function workspaceFailureNotice(payload: unknown, status: number): string {
  const record = payload && typeof payload === "object" ? (payload as { error?: unknown; message?: unknown; missing?: unknown }) : {};
  const nested = record.message && typeof record.message === "object" ? (record.message as { error?: unknown; missing?: unknown }) : null;
  const error = typeof record.error === "string" ? record.error : nested && typeof nested.error === "string" ? nested.error : typeof record.message === "string" ? record.message : "";
  const missingSource = Array.isArray(record.missing) ? record.missing : nested && Array.isArray(nested.missing) ? nested.missing : [];
  const missing = missingSource.filter((item): item is string => typeof item === "string").join(", ");
  const text = [error, missing].filter(Boolean).join(": ");
  if (text) return text.replace(/\s+/g, " ").slice(0, 240);
  return `The API could not complete that (${status})`;
}
