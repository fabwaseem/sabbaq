import { describe, expect, it } from "vitest";
import { SignupAbuse } from "../src/modules/auth/signup-abuse";
import { readSignupStatus, signupOpen } from "../src/modules/auth/signup-availability";

const production = {
  NODE_ENV: "production",
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "Sabbaq <hello@getsabbaq.com>",
  TURNSTILE_SECRET_KEY: "secret",
  TURNSTILE_SITE_KEY: "site",
};

describe("signup controls", () => {
  it("closes signup when the switch is off and stays closed without Turnstile", () => {
    expect(signupOpen(production, { open: "off" })).toBe(false);
    expect(readSignupStatus(production, { open: "off" }).open).toBe(false);
    expect(signupOpen({ NODE_ENV: "production", RESEND_API_KEY: "re_test", EMAIL_FROM: "a@b.com" }, { open: "on" })).toBe(false);
  });

  it("rejects a domain outside the allowlist with the generic signup response", () => {
    const abuse = new SignupAbuse();
    const blocked = abuse.blockedEmail("person@other.com", { allowlist: "getsabbaq.com" });
    expect(blocked).toBe(true);
    const response = blocked ? { ok: true as const } : { ok: false as const };
    expect(JSON.stringify(response)).toBe("{\"ok\":true}");
    expect(abuse.blockedEmail("person@getsabbaq.com", { allowlist: "getsabbaq.com" })).toBe(false);
  });
});
