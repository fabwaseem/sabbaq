import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import test from "node:test";
import worker, { envelopeAddress, forwardHeaders, inboundForwardDecision } from "./index.js";

test("only HTTP 400 is a permanent bounce", () => {
  assert.equal(inboundForwardDecision(200), "done");
  assert.equal(inboundForwardDecision(204), "done");
  assert.equal(inboundForwardDecision(400), "reject");
  for (const status of [401, 404, 413, 429, 500, 502, 503]) {
    assert.equal(inboundForwardDecision(status), "retry", String(status));
  }
});

test("the signature covers the envelope recipient, the envelope sender, and the raw bytes", async () => {
  const raw = new TextEncoder().encode("To: agent@gmail.com\r\n\r\nPhone: +971501234567");
  const headers = await forwardHeaders("s3cret", raw, {
    to: "leads+gulf-homes-abc123def456@in.getsabbaq.com",
    from: "agent@gmail.com",
  });
  assert.equal(headers["x-sabbaq-envelope-to"], "leads+gulf-homes-abc123def456@in.getsabbaq.com");
  assert.equal(headers["x-sabbaq-envelope-from"], "agent@gmail.com");
  const expected = createHmac("sha256", "s3cret")
    .update(Buffer.concat([
      Buffer.from("sabbaq-inbound-v2\nleads+gulf-homes-abc123def456@in.getsabbaq.com\nagent@gmail.com\n"),
      Buffer.from(raw),
    ]))
    .digest("hex");
  assert.equal(headers["x-sabbaq-signature"], `v2=${expected}`);
  const other = await forwardHeaders("s3cret", raw, { to: "leads+other-abc123def456@in.getsabbaq.com", from: "agent@gmail.com" });
  assert.notEqual(other["x-sabbaq-signature"], headers["x-sabbaq-signature"]);
});

test("envelope values cannot inject header lines", () => {
  assert.equal(envelopeAddress("a@b.com\r\nX-Evil: 1"), "a@b.comX-Evil: 1");
  assert.equal(envelopeAddress(undefined), "");
  assert.equal(envelopeAddress("ü@b.com"), "@b.com");
});

test("email() posts the envelope headers and bounces only on 400", async () => {
  const calls = [];
  const original = globalThis.fetch;
  let status = 200;
  globalThis.fetch = async (url, init) => {
    calls.push({ url, init });
    return new Response(null, { status });
  };
  try {
    const raw = "To: agent@gmail.com\r\n\r\nhello";
    const message = (rejects) => ({
      to: "leads+gulf-homes-abc123def456@in.getsabbaq.com",
      from: "agent@gmail.com",
      rawSize: raw.length,
      raw: new Response(raw).body,
      setReject: (reason) => rejects.push(reason),
    });
    const env = { INBOUND_EMAIL_SECRET: "s3cret", SABBAQ_INBOUND_URL: "https://example.test/in" };
    const rejects = [];
    await worker.email(message(rejects), env);
    assert.equal(calls.length, 1);
    assert.equal(calls[0].init.headers["x-sabbaq-envelope-to"], "leads+gulf-homes-abc123def456@in.getsabbaq.com");
    assert.match(calls[0].init.headers["x-sabbaq-signature"], /^v2=[a-f0-9]{64}$/);
    assert.deepEqual(rejects, []);

    status = 400;
    await worker.email(message(rejects), env);
    assert.deepEqual(rejects, ["Rejected"]);

    status = 401;
    calls.length = 0;
    await assert.rejects(worker.email(message([]), env), /status 401/);
    assert.equal(calls.length, 3);
  } finally {
    globalThis.fetch = original;
  }
});
