/**
 * Coexistence webhooks from a number that still uses the WhatsApp Business app.
 *
 * Banowi's webhook controller handles `messages`, statuses, and reactions.
 * It does not parse `history`, `smb_app_state_sync`, or `smb_message_echoes`.
 * Those three are added here. Echoes are messages an agent sent from the
 * Business app: they belong in the thread and count as the agent's reply for
 * SLA and first-reply. History is context only and must not move those clocks.
 */

export interface InboundMessageEvent {
  kind: "message";
  phoneNumberId: string;
  wabaId?: string;
  from: string;
  waMessageId: string;
  text: string;
  selectionId: string | null;
  /** Set when Meta delivers a template quick-reply button. */
  buttonPayload?: string | null;
  profileName?: string;
  mediaId?: string;
  voice: boolean;
  timestamp: string | null;
}

export interface EchoEvent {
  kind: "echo";
  phoneNumberId: string;
  wabaId?: string;
  from: string;
  to: string;
  waMessageId: string;
  text: string;
  timestamp: string | null;
}

export interface HistoryMessage {
  customerPhone: string;
  from: string;
  waMessageId: string;
  text: string;
  timestamp: string | null;
}

export interface HistoryEvent {
  kind: "history";
  phoneNumberId: string;
  wabaId?: string;
  messages: HistoryMessage[];
  error: string | null;
}

export interface StateSyncContact {
  phone: string;
  name: string;
  action: string;
}

export interface StateSyncEvent {
  kind: "state_sync";
  phoneNumberId: string;
  wabaId?: string;
  contacts: StateSyncContact[];
}

export interface StatusEvent {
  kind: "status";
  phoneNumberId: string;
  wabaId?: string;
  waMessageId: string;
  status: string;
  recipient: string;
  timestamp: string | null;
  billable: boolean | null;
  category: string | null;
  pricingModel: string | null;
  waConversationId: string | null;
  expiration: string | null;
  errorCode: string | null;
}

export type WebhookEvent = InboundMessageEvent | EchoEvent | HistoryEvent | StateSyncEvent | StatusEvent;

export function parseCloudWebhook(body: unknown): WebhookEvent[] {
  const root = asRecord(body);
  const entries = asArray(root?.entry);
  const events: WebhookEvent[] = [];
  for (const entry of entries) {
    const record = asRecord(entry);
    const wabaId = typeof record?.id === "string" ? record.id : "";
    for (const change of asArray(record?.changes)) {
      events.push(...eventsFromChange(asRecord(change), wabaId));
    }
  }
  return events;
}

function eventsFromChange(change: Record<string, unknown> | null, wabaId: string): WebhookEvent[] {
  if (!change) return [];
  const field = typeof change.field === "string" ? change.field : "messages";
  const value = asRecord(change.value);
  if (!value) return [];
  const phoneNumberId = metadataPhone(value);
  const stamp = <T extends WebhookEvent>(event: T): T => (wabaId ? { ...event, wabaId } : event);

  if (field === "smb_message_echoes") {
    return asArray(value.message_echoes).flatMap((row) => {
      const echo = echoFrom(phoneNumberId, asRecord(row));
      return echo ? [stamp(echo)] : [];
    });
  }

  if (field === "history") {
    return [stamp(historyFrom(phoneNumberId, value))];
  }

  if (field === "smb_app_state_sync") {
    return [stamp(stateSyncFrom(phoneNumberId, value))];
  }

  if (field !== "messages") return [];
  const messages = asArray(value.messages).flatMap((row) => {
    const message = messageFrom(phoneNumberId, asRecord(row), value);
    return message ? [stamp(message)] : [];
  });
  const statuses = asArray(value.statuses).flatMap((row) => {
    const status = statusFrom(phoneNumberId, asRecord(row));
    return status ? [stamp(status)] : [];
  });
  return [...messages, ...statuses];
}

function messageFrom(
  phoneNumberId: string,
  message: Record<string, unknown> | null,
  value: Record<string, unknown>,
): InboundMessageEvent | null {
  if (!message || typeof message.from !== "string" || typeof message.id !== "string") return null;
  const interactive = asRecord(message.interactive);
  const button = asRecord(interactive?.button_reply);
  const list = asRecord(interactive?.list_reply);
  const quick = asRecord(message.button);
  const buttonPayload = typeof quick?.payload === "string" && quick.payload ? quick.payload : null;
  const quickText = typeof quick?.text === "string" ? quick.text : "";
  const selectionId =
    (typeof button?.id === "string" && button.id) || (typeof list?.id === "string" && list.id) || null;
  const title =
    (typeof button?.title === "string" && button.title) || (typeof list?.title === "string" && list.title) || "";
  const textBody = asRecord(message.text);
  const text = (typeof textBody?.body === "string" && textBody.body) || title || quickText || buttonPayload || "";
  const audio = asRecord(message.audio) ?? asRecord(message.voice);
  const mediaId = typeof audio?.id === "string" ? audio.id : undefined;
  const contacts = asArray(value.contacts);
  const profile = asRecord(asRecord(contacts[0])?.profile);
  const profileName = typeof profile?.name === "string" ? profile.name : undefined;
  return {
    kind: "message",
    phoneNumberId,
    from: message.from,
    waMessageId: message.id,
    text,
    selectionId,
    buttonPayload,
    profileName,
    mediaId,
    voice: Boolean(mediaId || message.type === "audio"),
    timestamp: typeof message.timestamp === "string" ? message.timestamp : null,
  };
}

function statusFrom(phoneNumberId: string, row: Record<string, unknown> | null): StatusEvent | null {
  if (!row || typeof row.id !== "string") return null;
  const pricing = asRecord(row.pricing);
  const conversation = asRecord(row.conversation);
  const error = asRecord(asArray(row.errors)[0]);
  const code = error?.code;
  return {
    kind: "status",
    phoneNumberId,
    waMessageId: row.id,
    status: typeof row.status === "string" ? row.status : "",
    recipient: typeof row.recipient_id === "string" ? row.recipient_id : "",
    timestamp: typeof row.timestamp === "string" ? row.timestamp : null,
    billable: typeof pricing?.billable === "boolean" ? pricing.billable : null,
    category: typeof pricing?.category === "string" ? pricing.category : null,
    pricingModel: typeof pricing?.pricing_model === "string" ? pricing.pricing_model : null,
    waConversationId: typeof conversation?.id === "string" ? conversation.id : null,
    expiration:
      typeof conversation?.expiration_timestamp === "string" ? conversation.expiration_timestamp : null,
    errorCode: code == null ? null : String(code),
  };
}

const STATUS_RANK: Record<string, number> = { sent: 1, delivered: 2, read: 3, failed: 4 };

/** A later delivery state replaces an earlier one. Failed replaces anything except another failure. */
export function shouldApplyStatus(current: string, next: string): boolean {
  if (!next) return false;
  if (next === "failed") return current !== "failed";
  return (STATUS_RANK[next] ?? 0) > (STATUS_RANK[current] ?? 0);
}

function echoFrom(phoneNumberId: string, message: Record<string, unknown> | null): EchoEvent | null {
  if (!message || typeof message.id !== "string") return null;
  const to = typeof message.to === "string" ? message.to : "";
  if (!to) return null;
  return {
    kind: "echo",
    phoneNumberId,
    from: typeof message.from === "string" ? message.from : "",
    to,
    waMessageId: message.id,
    text: textOf(message),
    timestamp: typeof message.timestamp === "string" ? message.timestamp : null,
  };
}

function historyFrom(phoneNumberId: string, value: Record<string, unknown>): HistoryEvent {
  const messages: HistoryMessage[] = [];
  let error: string | null = null;
  for (const chunk of asArray(value.history)) {
    const record = asRecord(chunk);
    if (!record) continue;
    const errors = asArray(record.errors);
    const first = asRecord(errors[0]);
    if (typeof first?.title === "string") error = first.title;
    for (const thread of asArray(record.threads)) {
      const threadRecord = asRecord(thread);
      const customerPhone = typeof threadRecord?.id === "string" ? threadRecord.id : "";
      if (!customerPhone) continue;
      for (const row of asArray(threadRecord?.messages)) {
        const message = asRecord(row);
        if (!message || typeof message.id !== "string" || typeof message.from !== "string") continue;
        messages.push({
          customerPhone,
          from: message.from,
          waMessageId: message.id,
          text: textOf(message),
          timestamp: typeof message.timestamp === "string" ? message.timestamp : null,
        });
      }
    }
  }
  return { kind: "history", phoneNumberId, messages, error };
}

function stateSyncFrom(phoneNumberId: string, value: Record<string, unknown>): StateSyncEvent {
  const contacts: StateSyncContact[] = [];
  for (const row of asArray(value.state_sync)) {
    const record = asRecord(row);
    const contact = asRecord(record?.contact);
    const phone = typeof contact?.phone_number === "string" ? contact.phone_number : "";
    if (!phone) continue;
    const name =
      (typeof contact?.full_name === "string" && contact.full_name) ||
      (typeof contact?.first_name === "string" && contact.first_name) ||
      phone;
    contacts.push({
      phone,
      name,
      action: typeof record?.action === "string" ? record.action : "add",
    });
  }
  return { kind: "state_sync", phoneNumberId, contacts };
}

function textOf(message: Record<string, unknown>): string {
  const text = asRecord(message.text);
  if (typeof text?.body === "string") return text.body;
  const button = asRecord(message.button);
  if (typeof button?.text === "string") return button.text;
  return "";
}

function metadataPhone(value: Record<string, unknown>): string {
  const metadata = asRecord(value.metadata);
  return typeof metadata?.phone_number_id === "string" ? metadata.phone_number_id : "";
}

function asRecord(value: unknown): Record<string, unknown> | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  return value as Record<string, unknown>;
}

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

export interface ReplyClocks {
  firstReplyAt: Date | null;
  agentAckAt: Date | null;
}

/**
 * An echo is the agent replying from the WhatsApp Business app.
 *
 * The first echo before any desk reply sets the first-reply clock. Every
 * echo before an acknowledgement stops the SLA. A later echo does not move
 * a clock that already started.
 */
export function applyAgentEcho(current: ReplyClocks, at: Date): ReplyClocks & {
  countedFirstReply: boolean;
  countedSlaPickup: boolean;
} {
  return {
    firstReplyAt: current.firstReplyAt ?? at,
    agentAckAt: current.agentAckAt ?? at,
    countedFirstReply: current.firstReplyAt == null,
    countedSlaPickup: current.agentAckAt == null,
  };
}

/** History is prior context. It must not start or clear the live SLA clocks. */
export function historyAffectsLiveClocks(): boolean {
  return false;
}

export function echoTimestamp(timestamp: string | null, fallback = new Date()): Date {
  if (!timestamp) return fallback;
  const seconds = Number(timestamp);
  if (!Number.isFinite(seconds)) return fallback;
  return new Date(seconds * 1000);
}
