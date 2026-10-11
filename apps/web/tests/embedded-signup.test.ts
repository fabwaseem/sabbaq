import assert from "node:assert/strict";
import test from "node:test";
import { embeddedSignupOptions, selectionReady } from "../src/lib/embedded-signup.ts";

test("Embedded Signup login matches Meta's current extras", () => {
  const coexistence = embeddedSignupOptions("cfg-1", "coexistence");
  assert.equal(coexistence.config_id, "cfg-1");
  assert.equal(coexistence.response_type, "code");
  assert.equal(coexistence.override_default_response_type, true);
  assert.deepEqual(coexistence.extras, {
    setup: {},
    featureType: "whatsapp_business_app_onboarding",
    sessionInfoVersion: "3",
  });

  const fresh = embeddedSignupOptions("cfg-1", "new");
  assert.deepEqual(fresh.extras, { setup: {}, sessionInfoVersion: "3" });
  assert.equal("featureType" in fresh.extras, false);
});

test("coexistence can finish with only a WABA id; a new number still needs the phone id", () => {
  assert.equal(selectionReady("coexistence", { phoneNumberId: "", wabaId: "waba-1" }), true);
  assert.equal(selectionReady("coexistence", { phoneNumberId: "pn-1", wabaId: "waba-1" }), true);
  assert.equal(selectionReady("coexistence", { phoneNumberId: "", wabaId: "" }), false);
  assert.equal(selectionReady("new", { phoneNumberId: "", wabaId: "waba-1" }), false);
  assert.equal(selectionReady("new", { phoneNumberId: "pn-1", wabaId: "waba-1" }), true);
  assert.equal(selectionReady("new", null), false);
});
