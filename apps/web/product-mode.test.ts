import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { passwordOk } from "./src/lib/session.ts";

const previousMode = process.env.PRODUCT_MODE;
const previousPassword = process.env.DEMO_PASSWORD;

afterEach(() => {
  restore("PRODUCT_MODE", previousMode);
  restore("DEMO_PASSWORD", previousPassword);
});

test("shared demo password works only while PRODUCT_MODE is off", () => {
  delete process.env.PRODUCT_MODE;
  delete process.env.DEMO_PASSWORD;
  assert.equal(passwordOk("demo"), true);
  assert.equal(passwordOk("nope"), false);

  process.env.DEMO_PASSWORD = "desk";
  assert.equal(passwordOk("desk"), true);
  assert.equal(passwordOk("demo"), false);

  process.env.PRODUCT_MODE = "1";
  assert.equal(passwordOk("desk"), false);
  assert.equal(passwordOk("demo"), false);
});

function restore(name: "PRODUCT_MODE" | "DEMO_PASSWORD", value: string | undefined) {
  if (value === undefined) delete process.env[name];
  else process.env[name] = value;
}
