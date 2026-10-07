import { createHmac } from "crypto";

export function sessionToken(): string {
  const secret = process.env.SESSION_SECRET || "dev-session-secret";
  return createHmac("sha256", secret).update("awwal-ok").digest("hex");
}

export function passwordOk(password: string): boolean {
  return password === (process.env.DEMO_PASSWORD || "demo");
}
