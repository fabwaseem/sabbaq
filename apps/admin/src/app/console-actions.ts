"use server";

import { revalidatePath } from "next/cache";
import { ConsoleError, createWorkspace, inviteOwner, openWorkspace, retryWebhookEvent } from "@/lib/api";
import { currentOperator } from "@/lib/operator";
import type { ActionResult, CreatedWorkspace, InviteResult } from "@/lib/types";

function failed<T>(err: unknown, fallback: string): ActionResult<T> {
  if (err instanceof ConsoleError) {
    return { ok: false, error: err.message, fields: Object.keys(err.fields).length ? err.fields : undefined };
  }
  return { ok: false, error: fallback };
}

function text(form: FormData, name: string): string {
  const value = form.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export async function createWorkspaceAction(
  _previous: ActionResult<CreatedWorkspace> | null,
  form: FormData,
): Promise<ActionResult<CreatedWorkspace>> {
  const operator = await currentOperator();
  if (!operator) return { ok: false, error: "Sign-in required" };
  try {
    const data = await createWorkspace(
      {
        name: text(form, "name"),
        brandName: text(form, "brandName"),
        slug: text(form, "slug"),
        ownerEmail: text(form, "ownerEmail"),
      },
      operator,
    );
    revalidatePath("/workspaces");
    return { ok: true, data };
  } catch (err) {
    return failed(err, "Could not create the workspace");
  }
}

export async function inviteOwnerAction(
  _previous: ActionResult<InviteResult> | null,
  form: FormData,
): Promise<ActionResult<InviteResult>> {
  const operator = await currentOperator();
  if (!operator) return { ok: false, error: "Sign-in required" };
  try {
    const data = await inviteOwner({ workspaceId: text(form, "workspaceId"), email: text(form, "email") }, operator);
    return { ok: true, data };
  } catch (err) {
    return failed(err, "Could not send the invite");
  }
}

export async function openWorkspaceAction(workspaceId: string): Promise<ActionResult<{ url: string }>> {
  const operator = await currentOperator();
  if (!operator) return { ok: false, error: "Sign-in required" };
  try {
    const { url } = await openWorkspace(workspaceId, operator);
    return { ok: true, data: { url } };
  } catch (err) {
    return failed(err, "Could not open that workspace");
  }
}

export async function retryWebhookAction(id: string): Promise<ActionResult<{ id: string; status: string }>> {
  const operator = await currentOperator();
  if (!operator) return { ok: false, error: "Sign-in required" };
  try {
    const data = await retryWebhookEvent(id, operator);
    revalidatePath("/webhooks");
    return { ok: true, data };
  } catch (err) {
    return failed(err, "Could not retry that event");
  }
}
