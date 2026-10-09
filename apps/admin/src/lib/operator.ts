import { headers } from "next/headers";
import type { Operator } from "./api";

/** Access email set by middleware, plus the operator's address from Cloudflare. Null when not signed in. */
export async function currentOperator(): Promise<Operator | null> {
  const bag = await headers();
  const email = bag.get("x-sabbaq-email")?.trim() ?? "";
  if (!email) return null;
  const ip = bag.get("cf-connecting-ip")?.trim() || undefined;
  return { email, ip };
}
