import { avoidDubaiQuietHours, dubaiQuietHours } from "../listings/slots";

/** Raw webhook body cap. Larger messages are refused before they are stored. */
export const INBOUND_EMAIL_MAX_BYTES = 256 * 1024;

/** Stored text after attachments are dropped. */
export const INBOUND_EMAIL_MAX_TEXT = 64 * 1024;

export const INBOUND_EMAIL_DOMAIN = "in.getsabbaq.com";

export const PORTAL_INTRO_TEMPLATE = "portal_lead_intro_v1";

export type PortalId = "property_finder" | "bayut" | "dubizzle";

export type PortalLeadType = "call" | "email" | "whatsapp" | "unknown";

export type PortalParseConfidence = "high" | "low";

export interface PortalLeadFields {
  portal: PortalId | "unknown";
  confidence: PortalParseConfidence;
  name: string | null;
  /** E.164 with a leading plus. UAE is the default country for a national number. */
  phone: string | null;
  email: string | null;
  message: string | null;
  listingRef: string | null;
  /** Plain URL text. Callers must not fetch it. */
  listingUrl: string | null;
  propertyType: string | null;
  location: string | null;
  priceAed: number | null;
  bedrooms: number | null;
  leadType: PortalLeadType;
}

export type PortalParseResult =
  | { ok: true; lead: PortalLeadFields }
  | { ok: false; reason: "unparsed" };

export interface InboundEnvelope {
  messageId: string;
  from: string;
  to: string[];
  /**
   * Every address the headers name as a recipient, in lookup order: To, Cc, Delivered-To, X-Forwarded-To, X-Original-To.
   * A forwarded message keeps the original To:, so the workspace address may only appear in the later headers.
   */
  recipients: string[];
  subject: string;
  text: string;
  strippedAttachments: number;
}

/** Headers that may name the address the message was delivered to, in the order they are tried. */
export const INBOUND_RECIPIENT_HEADERS = ["to", "cc", "delivered-to", "x-forwarded-to", "x-original-to"] as const;

export const GMAIL_FORWARDING_SENDER = "forwarding-noreply@google.com";

export interface GmailForwardingConfirmation {
  /** The Gmail address that asked to forward to the workspace address. */
  requester: string | null;
  code: string | null;
  /** Only a Google mail-settings link is kept. Callers must not fetch it. */
  link: string | null;
}

/** `leads+<slug>-<12 hex>@in.getsabbaq.com`. The token is the last hyphen segment so a slug may contain hyphens. */
export function inboundEmailAddress(slug: string, token: string): string | null {
  const local = slug.trim().toLowerCase();
  const secret = token.trim().toLowerCase();
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(local)) return null;
  if (!/^[a-f0-9]{12}$/.test(secret)) return null;
  return `leads+${local}-${secret}@${INBOUND_EMAIL_DOMAIN}`;
}

export function parseInboundRecipient(value: string): { slug: string; token: string } | null {
  const address = value.trim().toLowerCase().replace(/^.*</, "").replace(/>.*$/, "").trim();
  const at = address.lastIndexOf("@");
  if (at < 0) return null;
  if (address.slice(at + 1) !== INBOUND_EMAIL_DOMAIN) return null;
  const local = address.slice(0, at);
  if (!local.startsWith("leads+")) return null;
  const body = local.slice("leads+".length);
  const dash = body.lastIndexOf("-");
  if (dash <= 0) return null;
  const slug = body.slice(0, dash);
  const token = body.slice(dash + 1);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) return null;
  if (!/^[a-f0-9]{12}$/.test(token)) return null;
  return { slug, token };
}

/** Every recipient the message claims. Workspace identity comes only from these addresses. */
export function inboundRecipients(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** The bare lowercase address from `Name <a@b>` or `a@b`. */
export function bareAddress(value: string | null | undefined): string {
  const raw = (value ?? "").trim();
  const angled = /<([^>]*)>/.exec(raw);
  return (angled ? angled[1] : raw).trim().toLowerCase();
}

/**
 * Gmail sends a confirmation to the forwarding address before auto-forwarding starts.
 * Returns the code and link so the agent can confirm, or null when the mail is not one.
 */
export function parseGmailForwardingConfirmation(input: {
  from?: string | null;
  subject?: string | null;
  text?: string | null;
}): GmailForwardingConfirmation | null {
  if (bareAddress(input.from) !== GMAIL_FORWARDING_SENDER) return null;
  const subject = input.subject ?? "";
  const text = (input.text ?? "").slice(0, INBOUND_EMAIL_MAX_TEXT);
  if (!/forwarding/i.test(subject) && !/forward/i.test(text)) return null;
  const code =
    /confirmation code\s*[:：]\s*(\d{6,12})/i.exec(text)?.[1] ??
    /\(#(\d{6,12})\)/.exec(subject)?.[1] ??
    null;
  const link = googleSettingsLink(text);
  const requester =
    /receive mail from\s+([^\s<>()]+@[^\s<>()]+)/i.exec(subject)?.[1] ??
    /([A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,})\s+has requested/i.exec(text)?.[1] ??
    null;
  if (!code && !link) return null;
  return { requester: requester ? requester.toLowerCase().slice(0, 320) : null, code, link };
}

function googleSettingsLink(text: string): string | null {
  for (const match of text.matchAll(/https:\/\/([^\s<>"'\/?#]+)[^\s<>"']*/gi)) {
    const host = match[1].toLowerCase();
    if (host !== "mail-settings.google.com" && host !== "mail.google.com" && host !== "isolated.mail.google.com") continue;
    return match[0].replace(/[).,]+$/, "").slice(0, 2000);
  }
  return null;
}

/**
 * National numbers are read as UAE. International numbers keep their country code.
 * Returns null when the result is not a plausible E.164 number.
 */
export function toE164(raw: string | null | undefined, defaultCountry = "AE"): string | null {
  if (!raw?.trim()) return null;
  let digits = raw.trim().replace(/[^\d+]/g, "");
  if (digits.startsWith("00")) digits = `+${digits.slice(2)}`;
  if (digits.startsWith("+")) {
    return e164(digits.slice(1));
  }
  if (defaultCountry.toUpperCase() === "AE") {
    if (digits.startsWith("971")) return e164(digits);
    if (digits.startsWith("0") && digits.length >= 9) return e164(`971${digits.slice(1)}`);
    if (/^5\d{8}$/.test(digits)) return e164(`971${digits}`);
  }
  if (digits.length >= 8 && digits.length <= 15) return e164(digits);
  return null;
}

function e164(digits: string): string | null {
  if (!/^[1-9]\d{7,14}$/.test(digits)) return null;
  return `+${digits}`;
}

/**
 * When the first template may be sent. 21:00–08:00 Asia/Dubai waits until 08:00.
 * 08:00 itself is a legal send time.
 */
export function portalIntroSendAt(now: Date): { at: Date; deferred: boolean } {
  if (Number.isNaN(now.getTime()) || !dubaiQuietHours(now)) return { at: now, deferred: false };
  const at = avoidDubaiQuietHours(now);
  return { at, deferred: at.getTime() !== now.getTime() };
}

export type PortalIntroPlan = "create_and_send" | "send_intro" | "attach_only" | "skip_opt_out";

/** An existing WhatsApp thread for the same phone is reused. A lead who already wrote is not templated again. */
export function portalIntroPlan(existing: { optedOut: boolean; hasIntro: boolean; hasLeadReply: boolean } | null): PortalIntroPlan {
  if (!existing) return "create_and_send";
  if (existing.optedOut) return "skip_opt_out";
  if (existing.hasLeadReply || existing.hasIntro) return "attach_only";
  return "send_intro";
}

export function portalDisplayName(portal: string | null | undefined): string {
  if (portal === "property_finder") return "Property Finder";
  if (portal === "bayut") return "Bayut";
  if (portal === "dubizzle") return "Dubizzle";
  return "the portal";
}

export function isPortalSource(source: string | null | undefined): boolean {
  return source === "property_finder" || source === "bayut" || source === "dubizzle" || source === "unknown";
}

/**
 * Turns a raw webhook body into headers and text. Attachments are counted and dropped.
 * HTML becomes text. No link is requested.
 */
export function readInboundBody(body: string, contentType = ""): InboundEnvelope | { error: "too_large" | "unreadable" } {
  if (byteLength(body) > INBOUND_EMAIL_MAX_BYTES) return { error: "too_large" };
  const type = contentType.toLowerCase();
  const trimmed = body.trim();
  if (!trimmed) return { error: "unreadable" };
  if (type.includes("json") || trimmed.startsWith("{")) {
    return readJsonMail(trimmed);
  }
  return readMime(body);
}

export function parsePortalEmail(input: { subject?: string | null; text?: string | null; from?: string | null }): PortalParseResult {
  const subject = input.subject ?? "";
  const text = (input.text ?? "").slice(0, INBOUND_EMAIL_MAX_TEXT);
  const from = input.from ?? "";
  const portal = detectPortal(`${from}\n${subject}\n${text}`);
  const fields = extractFields(text);
  const phone = toE164(fields.phone);
  if (!phone) return { ok: false, reason: "unparsed" };
  const confidence: PortalParseConfidence = portal ? "high" : "low";
  return {
    ok: true,
    lead: {
      portal: portal ?? "unknown",
      confidence,
      name: clip(fields.name, 120),
      phone,
      email: cleanEmail(fields.email),
      message: clip(fields.message, 2000),
      listingRef: clip(fields.ref, 80),
      listingUrl: httpUrl(fields.url),
      propertyType: clip(fields.type, 80),
      location: clip(fields.location, 120),
      priceAed: priceOf(fields.price),
      bedrooms: bedsOf(fields.beds),
      leadType: leadTypeOf(fields.leadType),
    },
  };
}

function detectPortal(blob: string): PortalId | null {
  const value = blob.toLowerCase();
  if (value.includes("propertyfinder") || value.includes("property finder")) return "property_finder";
  if (value.includes("bayut")) return "bayut";
  if (value.includes("dubizzle")) return "dubizzle";
  return null;
}

interface RawFields {
  name: string | null;
  phone: string | null;
  email: string | null;
  message: string | null;
  ref: string | null;
  url: string | null;
  type: string | null;
  location: string | null;
  price: string | null;
  beds: string | null;
  leadType: string | null;
}

function extractFields(text: string): RawFields {
  return {
    name: labeled(text, ["Contact name", "Caller name", "Lead name", "Customer name", "Name"]),
    phone: labeled(text, ["Phone number", "Lead phone", "Mobile", "Phone", "Contact number"]) ?? loosePhone(text),
    email: labeled(text, ["Email address", "Lead email", "Email"]),
    message: labeled(text, ["Lead message", "Message", "Enquiry", "Inquiry", "Comments"]),
    ref: labeled(text, ["Listing reference", "Property reference", "Reference number", "Reference ID", "Property ref", "Reference", "Ref"]),
    url: labeled(text, ["Listing URL", "Property link", "Ad link", "Link", "URL"]) ?? firstHttp(text),
    type: labeled(text, ["Property type", "Category", "Type"]),
    location: labeled(text, ["Location", "Neighbourhood", "Neighborhood", "Community", "Area"]),
    price: labeled(text, ["Price"]),
    beds: labeled(text, ["Bedrooms", "Beds"]),
    leadType: labeled(text, ["Lead type", "Lead source", "Contact method", "Enquiry type", "Inquiry type"]),
  };
}

/** A phone written in free text, used only when no labelled phone field is present. */
function loosePhone(text: string): string | null {
  const match = text.match(/(?:\+|00)?\d[\d\s()-]{7,16}\d/);
  return match ? match[0] : null;
}

function labeled(text: string, labels: string[]): string | null {
  const lines = text.split(/\n/).map((line) => line.trim());
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    for (const label of labels) {
      const match = new RegExp(`^${escapeRegExp(label)}\\s*[:：]\\s*(.*)$`, "i").exec(line);
      if (!match) continue;
      const inline = match[1].trim();
      if (inline) return inline;
      const next = lines.slice(i + 1).find((item) => item);
      if (next && !looksLabeled(next)) return next;
    }
  }
  return null;
}

function looksLabeled(line: string): boolean {
  return /^[A-Za-z][A-Za-z ]{1,40}:\s*\S/.test(line);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function leadTypeOf(raw: string | null): PortalLeadType {
  const value = (raw ?? "").toLowerCase();
  if (/whats\s*app|واتس/.test(value)) return "whatsapp";
  if (/\bcall\b|\bphone\b|\bdial\b/.test(value)) return "call";
  if (/e-?mail/.test(value)) return "email";
  return "unknown";
}

function priceOf(raw: string | null): number | null {
  if (!raw) return null;
  const digits = raw.replace(/[^\d]/g, "");
  if (!digits) return null;
  const value = Number(digits);
  if (!Number.isFinite(value) || value <= 0 || value > 1_000_000_000) return null;
  return value;
}

function bedsOf(raw: string | null): number | null {
  if (!raw) return null;
  const match = raw.match(/\d+/);
  if (!match) return null;
  const value = Number(match[0]);
  if (!Number.isInteger(value) || value < 0 || value > 20) return null;
  return value;
}

function cleanEmail(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
  return match ? match[0].toLowerCase() : null;
}

function firstHttp(text: string): string | null {
  const match = text.match(/https?:\/\/[^\s<>"']+/i);
  return match ? match[0] : null;
}

function httpUrl(raw: string | null): string | null {
  if (!raw) return null;
  const match = raw.match(/https?:\/\/[^\s<>"']+/i);
  if (!match) return null;
  const value = match[0].replace(/[).,]+$/, "");
  if (!/^https?:\/\//i.test(value)) return null;
  return value;
}

function clip(value: string | null, max: number): string | null {
  const trimmed = value?.replace(/\s+/g, " ").trim() ?? "";
  if (!trimmed) return null;
  return trimmed.slice(0, max);
}

function readJsonMail(raw: string): InboundEnvelope | { error: "unreadable" } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { error: "unreadable" };
  }
  if (!parsed || typeof parsed !== "object") return { error: "unreadable" };
  const root = parsed as Record<string, unknown>;
  if (typeof root.raw === "string") return readMime(root.raw);
  const data = root.data && typeof root.data === "object" ? (root.data as Record<string, unknown>) : root;
  const text = typeof data.text === "string" ? data.text : "";
  const html = typeof data.html === "string" ? data.html : "";
  const body = (text || htmlToText(html)).slice(0, INBOUND_EMAIL_MAX_TEXT);
  if (!body && typeof data.subject !== "string") return { error: "unreadable" };
  const toRaw = data.to;
  const to = Array.isArray(toRaw) ? toRaw.filter((item): item is string => typeof item === "string") : typeof toRaw === "string" ? inboundRecipients(toRaw) : [];
  const ccRaw = data.cc;
  const cc = Array.isArray(ccRaw) ? ccRaw.filter((item): item is string => typeof item === "string") : typeof ccRaw === "string" ? inboundRecipients(ccRaw) : [];
  const messageId = firstString(data, ["message_id", "messageId", "email_id"]) || hashMessage(`${to.join(",")}\n${body}`);
  return {
    messageId: normalMessageId(messageId),
    from: typeof data.from === "string" ? data.from.slice(0, 320) : "",
    to,
    recipients: [...to, ...cc],
    subject: typeof data.subject === "string" ? data.subject.slice(0, 300) : "",
    text: body,
    strippedAttachments: Array.isArray(data.attachments) ? data.attachments.length : 0,
  };
}

function readMime(raw: string): InboundEnvelope | { error: "unreadable" } {
  const splitAt = raw.search(/\r?\n\r?\n/);
  if (splitAt < 0) return { error: "unreadable" };
  const headerBlob = raw.slice(0, splitAt);
  const body = raw.slice(splitAt).replace(/^\r?\n\r?\n/, "");
  const headers = parseHeaders(headerBlob);
  const recipients = recipientHeaders(headerBlob);
  const contentType = headers.get("content-type") ?? "text/plain";
  const decoded = decodeBody(body, headers.get("content-transfer-encoding") ?? "");
  let text = "";
  let stripped = 0;
  if (/multipart\//i.test(contentType)) {
    const boundary = /boundary="?([^";]+)"?/i.exec(contentType)?.[1];
    if (!boundary) return { error: "unreadable" };
    const parts = decoded.split(new RegExp(`--${escapeRegExp(boundary)}`));
    for (const part of parts) {
      if (!part.trim() || part.trim() === "--") continue;
      const partSplit = part.search(/\r?\n\r?\n/);
      if (partSplit < 0) continue;
      const partHeaders = parseHeaders(part.slice(0, partSplit).replace(/^\r?\n/, ""));
      const partBody = part.slice(partSplit).replace(/^\r?\n\r?\n/, "").replace(/\r?\n--$/, "");
      const disposition = partHeaders.get("content-disposition") ?? "";
      const partType = partHeaders.get("content-type") ?? "text/plain";
      if (/attachment/i.test(disposition) || /filename=/i.test(disposition) || !/^text\/(plain|html)/i.test(partType)) {
        stripped += 1;
        continue;
      }
      const partText = decodeBody(partBody, partHeaders.get("content-transfer-encoding") ?? "");
      const plain = /^text\/html/i.test(partType) ? htmlToText(partText) : partText;
      if (!text) text = plain;
    }
  } else if (/^text\/html/i.test(contentType)) {
    text = htmlToText(decoded);
  } else if (/^text\/plain/i.test(contentType) || !contentType) {
    text = decoded;
  } else {
    stripped += 1;
  }
  const messageId = headers.get("message-id") || hashMessage(`${headers.get("from") ?? ""}\n${headers.get("subject") ?? ""}\n${text}`);
  return {
    messageId: normalMessageId(messageId),
    from: (headers.get("from") ?? "").slice(0, 320),
    to: inboundRecipients(headers.get("to") ?? ""),
    recipients,
    subject: (headers.get("subject") ?? "").slice(0, 300),
    text: text.slice(0, INBOUND_EMAIL_MAX_TEXT),
    strippedAttachments: stripped,
  };
}

function parseHeaders(blob: string): Map<string, string> {
  const folded = blob.replace(/\r?\n[ \t]+/g, " ");
  const headers = new Map<string, string>();
  for (const line of folded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    headers.set(line.slice(0, colon).trim().toLowerCase(), line.slice(colon + 1).trim());
  }
  return headers;
}

/** Every occurrence of the recipient headers (Delivered-To is often repeated), To first. */
function recipientHeaders(blob: string): string[] {
  const folded = blob.replace(/\r?\n[ \t]+/g, " ");
  const found = new Map<string, string[]>();
  for (const line of folded.split(/\r?\n/)) {
    const colon = line.indexOf(":");
    if (colon < 1) continue;
    const name = line.slice(0, colon).trim().toLowerCase();
    if (!(INBOUND_RECIPIENT_HEADERS as readonly string[]).includes(name)) continue;
    const list = found.get(name) ?? [];
    list.push(...inboundRecipients(line.slice(colon + 1).trim()));
    found.set(name, list);
  }
  return INBOUND_RECIPIENT_HEADERS.flatMap((name) => found.get(name) ?? []).slice(0, 50);
}

function decodeBody(body: string, encoding: string): string {
  const value = encoding.toLowerCase();
  if (value.includes("base64")) return decodeBase64(body);
  if (value.includes("quoted-printable")) return decodeQuotedPrintable(body);
  return body;
}

function decodeQuotedPrintable(input: string): string {
  const soft = input.replace(/=\r?\n/g, "");
  const bytes: number[] = [];
  for (let i = 0; i < soft.length; i += 1) {
    if (soft[i] === "=" && /^[0-9A-Fa-f]{2}$/.test(soft.slice(i + 1, i + 3))) {
      bytes.push(Number.parseInt(soft.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const code = soft.charCodeAt(i);
      if (code <= 0xff) bytes.push(code);
    }
  }
  return utf8Decode(bytes);
}

function decodeBase64(input: string): string {
  const clean = input.replace(/\s/g, "");
  if (!clean || clean.length % 4 === 1) return "";
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  const bytes: number[] = [];
  let buffer = 0;
  let bits = 0;
  for (const char of clean) {
    if (char === "=") break;
    const value = alphabet.indexOf(char);
    if (value < 0) return "";
    buffer = (buffer << 6) | value;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      bytes.push((buffer >> bits) & 0xff);
    }
  }
  return utf8Decode(bytes);
}

function utf8Decode(bytes: number[]): string {
  let out = "";
  for (let i = 0; i < bytes.length; ) {
    const b0 = bytes[i] ?? 0;
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if (b0 < 0xe0 && i + 1 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x1f) << 6) | ((bytes[i + 1] ?? 0) & 0x3f));
      i += 2;
    } else if (b0 < 0xf0 && i + 2 < bytes.length) {
      out += String.fromCharCode(((b0 & 0x0f) << 12) | (((bytes[i + 1] ?? 0) & 0x3f) << 6) | ((bytes[i + 2] ?? 0) & 0x3f));
      i += 3;
    } else if (i + 3 < bytes.length) {
      const code =
        ((b0 & 0x07) << 18) |
        (((bytes[i + 1] ?? 0) & 0x3f) << 12) |
        (((bytes[i + 2] ?? 0) & 0x3f) << 6) |
        ((bytes[i + 3] ?? 0) & 0x3f);
      out += String.fromCodePoint(code);
      i += 4;
    } else {
      i += 1;
    }
  }
  return out;
}

/** Tags become text. href values are copied as text and never requested. */
export function htmlToText(html: string): string {
  return html
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<img\b[^>]*>/gi, " ")
    .replace(/<a\b[^>]*href\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, (_match, href: string, text: string) => {
      return `${text.replace(/<[^>]+>/g, " ")} ${href}`;
    })
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/p>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#(\d+);/g, (_match, num: string) => String.fromCodePoint(Number(num)))
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n");
}

export function normalMessageId(value: string): string {
  const trimmed = value.trim().replace(/^<|>$/g, "").trim().toLowerCase();
  return trimmed.slice(0, 500) || "missing";
}

function firstString(data: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = data[key];
    if (typeof value === "string" && value.trim()) return value.trim();
  }
  return "";
}

function hashMessage(value: string): string {
  let hash = 2166136261;
  for (let i = 0; i < value.length; i += 1) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `hash:${(hash >>> 0).toString(16)}`;
}

function byteLength(value: string): number {
  let size = 0;
  for (let i = 0; i < value.length; i += 1) {
    const code = value.charCodeAt(i);
    if (code < 0x80) size += 1;
    else if (code < 0x800) size += 2;
    else if (code >= 0xd800 && code <= 0xdbff) {
      size += 4;
      i += 1;
    } else size += 3;
  }
  return size;
}
