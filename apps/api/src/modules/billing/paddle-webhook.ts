import { createHmac, timingSafeEqual } from "crypto";

/** Paddle retries for days, so replays are expected; the dedupe key makes them harmless. This bounds a stolen body. */
export const PADDLE_SIGNATURE_TOLERANCE_SECONDS = 300;

export interface PaddleEvent {
  eventId: string;
  eventType: string;
  occurredAt: string;
  data: Record<string, unknown>;
}

/** What the billing state machine reads from a subscription or transaction event. */
export interface PaddleFacts {
  subscriptionId: string | null;
  customerId: string | null;
  transactionId: string | null;
  status: string | null;
  priceIds: string[];
  /** `custom_data.workspaceId`. Stored for the inbox row only. Billing ignores it. */
  workspaceId: string | null;
  periodStart: Date | null;
  periodEnd: Date | null;
  occurredAt: Date | null;
  /** `data.updated_at`. The subscription object's version, which can be older than `occurred_at`. */
  updatedAt: Date | null;
}

/**
 * `Paddle-Signature: ts=1671552777;h1=<hex>`. The signed payload is `${ts}:${rawBody}` with
 * HMAC-SHA256 and the destination's secret key. During a secret rotation Paddle sends two h1 values.
 */
export function verifyPaddleSignature(
  raw: Buffer | undefined,
  header: string | undefined,
  secret: string,
  nowMs = Date.now(),
  toleranceSeconds = PADDLE_SIGNATURE_TOLERANCE_SECONDS,
): boolean {
  if (!raw || !header || !secret) return false;
  let ts = "";
  const signatures: string[] = [];
  for (const part of header.split(";")) {
    const index = part.indexOf("=");
    if (index <= 0) continue;
    const key = part.slice(0, index).trim();
    const value = part.slice(index + 1).trim();
    if (key === "ts") ts = value;
    else if (key === "h1" && /^[a-f0-9]{64}$/i.test(value)) signatures.push(value.toLowerCase());
  }
  if (!/^\d{1,12}$/.test(ts) || signatures.length === 0) return false;
  if (Math.abs(nowMs / 1000 - Number(ts)) > toleranceSeconds) return false;
  const expected = createHmac("sha256", secret).update(`${ts}:`).update(raw).digest();
  let ok = false;
  for (const signature of signatures) {
    if (timingSafeEqual(expected, Buffer.from(signature, "hex"))) ok = true;
  }
  return ok;
}

export function parsePaddleEvent(body: unknown): PaddleEvent | null {
  const record = asRecord(body);
  if (!record) return null;
  const eventId = text(record.event_id);
  const eventType = text(record.event_type);
  const data = asRecord(record.data);
  if (!eventId || !/^[A-Za-z0-9_-]{1,100}$/.test(eventId) || !eventType || eventType.length > 100 || !data) return null;
  return { eventId, eventType, occurredAt: text(record.occurred_at) ?? "", data };
}

export function paddleFacts(event: PaddleEvent): PaddleFacts {
  const { data } = event;
  const isSubscription = event.eventType.startsWith("subscription.");
  const isTransaction = event.eventType.startsWith("transaction.");
  const period = asRecord(isSubscription ? data.current_billing_period : data.billing_period);
  const custom = asRecord(data.custom_data);
  const items = Array.isArray(data.items) ? data.items : [];
  const priceIds = items
    .map((item) => {
      const row = asRecord(item);
      return text(asRecord(row?.price)?.id) ?? text(row?.price_id);
    })
    .filter((id): id is string => Boolean(id));
  return {
    subscriptionId: isSubscription ? prefixed(data.id, "sub_") : prefixed(data.subscription_id, "sub_"),
    customerId: prefixed(data.customer_id, "ctm_"),
    transactionId: isTransaction ? prefixed(data.id, "txn_") : prefixed(data.transaction_id, "txn_"),
    status: text(data.status),
    priceIds: [...new Set(priceIds)],
    workspaceId: workspaceIdFrom(custom?.workspaceId),
    periodStart: date(period?.starts_at),
    periodEnd: date(period?.ends_at),
    occurredAt: date(event.occurredAt),
    updatedAt: date(data.updated_at),
  };
}

/**
 * When this subscription snapshot was current. `updated_at` wins; `occurred_at` is only the fallback.
 * A `subscription.created` notification can be delivered after a newer `trialing` event.
 */
export function paddleStateAt(facts: PaddleFacts): Date | null {
  return facts.updatedAt ?? facts.occurredAt;
}

/** The inbox row's workspace hint. Not trusted for writes; see BillingService. */
export function paddleWorkspaceHint(body: unknown): string | null {
  const event = parsePaddleEvent(body);
  return event ? workspaceIdFrom(asRecord(event.data.custom_data)?.workspaceId) : null;
}

function workspaceIdFrom(value: unknown): string | null {
  const id = text(value);
  return id && /^[A-Za-z0-9_-]{1,64}$/.test(id) ? id : null;
}

function prefixed(value: unknown, prefix: string): string | null {
  const id = text(value);
  return id && id.startsWith(prefix) && id.length <= 100 ? id : null;
}

function date(value: unknown): Date | null {
  const raw = text(value);
  if (!raw) return null;
  const parsed = new Date(raw);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function text(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : null;
}
