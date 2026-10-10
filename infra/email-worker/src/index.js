const MAX_BYTES = 256 * 1024;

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

/**
 * Cloudflare Email Routing calls email() with the raw message.
 * This worker checks the size, signs the bytes, and POSTs them to Sabbaq.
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
    const signature = await hmacHex(env.INBOUND_EMAIL_SECRET, raw);
    let lastError = "inbound forward failed";
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const response = await fetch(env.SABBAQ_INBOUND_URL, {
          method: "POST",
          headers: {
            "content-type": "message/rfc822",
            "x-sabbaq-signature": signature,
          },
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

async function hmacHex(secret, bytes) {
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
