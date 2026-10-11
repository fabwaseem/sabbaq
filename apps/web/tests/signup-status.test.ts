import assert from "node:assert/strict";
import test from "node:test";
import { copy } from "../src/lib/i18n.ts";
import { localBookingUrl, parseSignupStatus, signupBookingUrl, signupFormOpen } from "../src/lib/signup-status.ts";

const CLOSED = "Self-serve signup opens soon — book a demo";

test("the closed signup line matches in English and is translated in Arabic", () => {
  assert.equal(`${copy("en").signupClosedBefore}${copy("en").signupClosedLink}`, CLOSED);
  assert.equal(copy("en").authErrors.signup_unavailable, `${CLOSED}.`);
  assert.match(`${copy("ar").signupClosedBefore}${copy("ar").signupClosedLink}`, /\p{Script=Arabic}/u);
  assert.notEqual(copy("ar").signupClosedLink, copy("en").signupClosedLink);
});

test("the form stays hidden unless signup is open and production has a Turnstile site key", () => {
  const closed = parseSignupStatus({ open: false, bookingUrl: "https://calendly.com/sabbaq/demo" });
  const open = parseSignupStatus({ open: true, bookingUrl: "http://calendly.com/nope" });
  assert.equal(closed.open, false);
  assert.equal(closed.bookingUrl, "https://calendly.com/sabbaq/demo");
  assert.equal(open.bookingUrl, null);
  assert.equal(signupFormOpen(closed, { NODE_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }), false);
  assert.equal(signupFormOpen(open, { NODE_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }), true);
  assert.equal(signupFormOpen(open, { NODE_ENV: "production" }), false);
  assert.equal(signupFormOpen(null, { NODE_ENV: "production", NEXT_PUBLIC_TURNSTILE_SITE_KEY: "site" }), false);
  assert.equal(signupFormOpen(null, { NODE_ENV: "development" }), true);
  assert.equal(
    signupBookingUrl(closed, null),
    "https://calendly.com/sabbaq/demo",
  );
  assert.equal(localBookingUrl({ NEXT_PUBLIC_CALENDAR_URL: "https://calendly.com/sabbaq/demo" }), "https://calendly.com/sabbaq/demo");
  assert.equal(localBookingUrl({ NEXT_PUBLIC_BOOKING_URL: "http://calendly.com/sabbaq/demo" }), null);
});
