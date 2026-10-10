const MAX_BYTES = 256 * 1024;
const MAX_ADDRESS = 320;

/** Prefix for the signature that covers the SMTP envelope and the raw bytes. */
export const ENVELOPE_SIGNATURE_VERSION = "v2";
const ENVELOPE_CONTEXT = "sabbaq-inbound-v2";

/**
 * What to do with the API's HTTP status.
 * 2xx is delivered. 400 is a permanent bounce (malformed or too large for the parser).
 * 401, 404, 413, 429, 5xx, and anything else are retried so Email Routing holds the mail.
 */
export function inboundForwardDecision(status) {
  if (status >= 200 && status < 300) return "done";
  if (status === 400) return "reject";
  return "retry";
}

/** Header-safe envelope address: printable ASCII only, no CR/LF, trimmed and capped. */
export function envelopeAddress(value) {
  return String(value ?? "")
    .replace(/[^\x20-\x7e]/g, "")
    .trim()
    .slice(0, MAX_ADDRESS);
}

/**
 * The exact bytes the HMAC covers: a context line, the envelope recipient, the envelope sender, then the raw message.
 * The API rebuilds the same bytes from the headers it receives, so a changed envelope header fails the check.
 */
export function envelopeSigningBytes(envelopeTo, envelopeFrom, raw) {
  const prefix = new TextEncoder().encode(`${ENVELOPE_CONTEXT}\n${envelopeTo}\n${envelopeFrom}\n`);
  const out = new Uint8Array(prefix.byteLength + raw.byteLength);
  out.set(prefix, 0);
  out.set(raw, prefix.byteLength);
  return out;
}

/** Headers for the POST. The envelope travels as headers and is part of the signature. */
export async function forwardHeaders(secret, raw, envelope) {
  const to = envelopeAddress(envelope?.to);
  const from = envelopeAddress(envelope?.from);
  const signature = await hmacHex(secret, envelopeSigningBytes(to, from, raw));
  return {
    "content-type": "message/rfc822",
    "x-sabbaq-envelope-to": to,
    "x-sabbaq-envelope-from": from,
    "x-sabbaq-signature": `${ENVELOPE_SIGNATURE_VERSION}=${signature}`,
  };
}

/**
 * Cloudflare Email Routing calls email() with the raw message.
 * This worker checks the size, signs the envelope and the bytes, and POSTs them to Sabbaq.
 * The envelope recipient matters: a Gmail auto-forward keeps the agent's own address in To:,
 * so the API finds the workspace from the envelope first.
 * A transient API failure is thrown so Email Routing retries. setReject is a permanent SMTP error.
 */
export default {
  async email(message, env) {
    if (!env.INBOUND_EMAIL_SECRET || !env.SABBAQ_INBOUND_URL) {
      throw new Error("inbound email worker is not configured");
    }
    if (message.rawSize > MAX_BYTES) {
      message.setReject("Message too large");
      return;
    }
    const raw = new Uint8Array(await new Response(message.raw).arrayBuffer());
    if (raw.byteLength > MAX_BYTES) {
      message.setReject("Message too large");
      return;
    }
    const headers = await forwardHeaders(env.INBOUND_EMAIL_SECRET, raw, { to: message.to, from: message.from });
    let lastError = "inbound forward failed";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(env.SABBAQ_INBOUND_URL, {
          method: "POST",
          headers,
          body: raw,
        });
        const decision = inboundForwardDecision(response.status);
        if (decision === "done") return;
        lastError = `status ${response.status}`;
        if (decision === "reject") {
          message.setReject("Rejected");
          return;
        }
      } catch (error) {
        lastError = error instanceof Error ? error.message : "fetch failed";
      }
    }
    throw new Error(lastError);
  },
};

export async function hmacHex(secret, bytes) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, bytes);
  return [...new Uint8Array(mac)].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}
