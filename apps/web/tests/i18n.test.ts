import assert from "node:assert/strict";
import test from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { linkedLocale } from "../src/lib/account.ts";
import { copy, sidebarAgents, sidebarPerson, weeklyReportNote } from "../src/lib/i18n.ts";
import { fillNodes, Ltr } from "../src/lib/ltr.ts";
import { csvErrorText } from "../src/lib/onboarding.ts";

const ARABIC = /\p{Script=Arabic}/u;

function leaves(value: unknown, path = ""): Array<[string, unknown]> {
  if (value && typeof value === "object" && !Array.isArray(value)) {
    return Object.entries(value).flatMap(([key, child]) => leaves(child, path ? `${path}.${key}` : key));
  }
  return [[path, value]];
}

test("the Arabic copy has every English key, and the self-serve screens are translated", () => {
  const en = new Map(leaves(copy("en")));
  const ar = new Map(leaves(copy("ar")));
  for (const [key, value] of en) {
    assert.ok(ar.has(key), `ar is missing ${key}`);
    if (typeof value === "string" && value.trim()) assert.equal(typeof ar.get(key), "string", `ar ${key} is not text`);
  }
  const english: string[] = [];
  for (const [key, value] of ar) {
    if (!/^(account|authErrors|onboarding\.(billing|errors|csvErrors))\./.test(key) || typeof value !== "string" || !value) continue;
    if (/^[{}\w\s,.+:|\-–—()]*$/.test(value.replace(/[A-Za-z]/g, "")) && !/[A-Za-z]{3}/.test(value.replace(/\{\w+\}/g, ""))) continue;
    if (!ARABIC.test(value)) english.push(`${key}: ${value}`);
  }
  assert.deepEqual(english, []);
});

test("settings copy matches the desk, and the weekly report follows the toggle", () => {
  assert.doesNotMatch(copy("en").settingsHelp, /Rename the desk per prospect/);
  assert.doesNotMatch(copy("ar").settingsHelp, /لكل عميل محتمل/);
  assert.match(copy("en").settingsHelp, /brokerage name/);
  assert.match(copy("ar").settingsHelp, ARABIC);
  assert.equal(weeklyReportNote(2, true, "en"), copy("en").reportRecipientsSend);
  assert.equal(weeklyReportNote(0, true, "en"), copy("en").reportOwnerSends);
  assert.equal(weeklyReportNote(0, false, "en"), copy("en").reportNothingSent);
  assert.equal(weeklyReportNote(0, false, "ar"), copy("ar").reportNothingSent);
  assert.match(copy("ar").reportOwnerSends, ARABIC);
  assert.match(copy("en").onboarding.listings.permitsMissingOne, /1 listing has|\{count\} listing has/);
  assert.match(copy("ar").onboarding.golive.warnings.missing_permits_one, ARABIC);
});

test("the sidebar uses the signed-in email and hides an unknown agent count", () => {
  assert.equal(sidebarPerson({ displayName: "", email: "waseem@getsabbaq.com" }), "waseem@getsabbaq.com");
  assert.equal(sidebarPerson({ displayName: "—", email: "waseem@getsabbaq.com" }), "waseem@getsabbaq.com");
  assert.equal(sidebarPerson({ displayName: "Noor Haddad", email: "noor@palm.ae" }), "Noor Haddad");
  assert.equal(sidebarPerson({ displayName: "  ", email: null }), null);
  assert.equal(sidebarAgents(null, "en", { superadmin: true }), null);
  assert.equal(sidebarAgents(0, "en", { superadmin: true }), null);
  assert.equal(sidebarAgents(0, "ar", { superadmin: true, impersonating: true }), "0 وكلاء");
  assert.equal(sidebarAgents(1, "en", { superadmin: false }), "1 agent");
  assert.equal(sidebarAgents(3, "ar", null), "3 وكلاء");
});

test("the sidebar names the signed-in user, never the escalation manager or contact", () => {
  assert.equal(
    sidebarPerson(
      { displayName: "Waseem Khan", email: "waseem@getsabbaq.com", managerName: "QA Manager", contact: "qa@palm.ae" },
      { displayName: "Noor Haddad", contact: "qa@palm.ae" },
    ),
    "Waseem Khan",
  );
  assert.equal(
    sidebarPerson({ name: "Noor Haddad", email: "noor@palm.ae", managerName: "QA Manager" }, { displayName: "QA Manager" }),
    "Noor Haddad",
  );
  assert.equal(
    sidebarPerson({ email: "waseem@getsabbaq.com", managerName: "QA Manager", contact: "Ada" }, { displayName: "  Noor Haddad  " }),
    "Noor Haddad",
  );
  assert.equal(
    sidebarPerson({ email: "waseem@getsabbaq.com", managerName: "QA Manager" }, { name: "Noor Haddad", contact: "Ada" }),
    "Noor Haddad",
  );
  assert.equal(
    sidebarPerson(
      { displayName: "—", email: "  waseem@getsabbaq.com  ", managerName: "QA Manager", contact: "Ada" },
      { displayName: " ", contact: "Ada" },
    ),
    "waseem@getsabbaq.com",
  );
  assert.equal(sidebarPerson({ managerName: "QA Manager", contact: "Ada" }, { contact: "Ada" }), null);
  assert.equal(sidebarPerson(null, { email: "noor@palm.ae", managerName: "QA Manager" }), "noor@palm.ae");
});

test("portal email waits until 08:00 only during quiet hours", () => {
  assert.match(copy("en").portalEmailHelp, /quiet hours \(21:00–08:00 Dubai\)/);
  assert.match(copy("en").portalEmailHelp, /waits until 08:00/);
  assert.doesNotMatch(copy("en").portalEmailHelp, /and it waits until 08:00 Dubai time/);
  assert.match(copy("ar").portalEmailHelp, /21:00–08:00/);
  assert.match(copy("ar").portalEmailHelp, /08:00/);
  assert.match(copy("ar").portalEmailHelp, ARABIC);
});

test("the Arabic signup title is present", () => {
  assert.match(copy("ar").signupTitle, ARABIC);
  assert.match(copy("ar").account.signupTitle, ARABIC);
  assert.notEqual(copy("ar").signupTitle, copy("en").signupTitle);
});

test("prices sit in an LTR node inside Arabic text", () => {
  const html = renderToStaticMarkup(
    createElement("p", null, ...fillNodes(copy("ar").onboarding.billing.aedAbout, { aed: createElement(Ltr, null, "5,470") })),
  );
  assert.match(html, /<bdi dir="ltr">5,470<\/bdi>/);
  assert.match(html, ARABIC);
  const overage = renderToStaticMarkup(
    createElement(
      "p",
      null,
      ...fillNodes(copy("ar").onboarding.billing.overageMany, {
        blocks: "2",
        size: "100",
        aed: createElement(Ltr, null, "100"),
        usd: createElement(Ltr, null, "27.22"),
      }),
    ),
  );
  assert.match(overage, /<bdi dir="ltr">27\.22<\/bdi>/);
  assert.doesNotMatch(overage, /\{(aed|usd)\}/);
});

test("a ?locale link from the site sets the language before the first paint", () => {
  assert.equal(linkedLocale("/signup", "?locale=ar", "en"), "ar");
  assert.equal(linkedLocale("/signup", "?locale=ar", undefined), "ar");
  assert.equal(linkedLocale("/signup", "?locale=ar", "ar"), null);
  assert.equal(linkedLocale("/signup", "?locale=fr", "en"), null);
  assert.equal(linkedLocale("/signup", "", "en"), null);
  assert.equal(linkedLocale("/api/signup", "?locale=ar", "en"), null);
  assert.equal(linkedLocale("/login", "?locale=en", "ar"), "en");
});

test("CSV row problems use the reader's language and fall back to the API message", () => {
  const templates = copy("ar").onboarding.csvErrors;
  const unknown = { row: 3, field: "areas", code: "unknown_area", value: "Arabian Ranches", message: "unknown area Arabian Ranches" };
  assert.match(csvErrorText(templates, unknown), ARABIC);
  assert.ok(csvErrorText(templates, unknown).includes("Arabian Ranches"));
  assert.equal(csvErrorText(templates, { row: 2, field: "x", message: "old build message" }), "old build message");
  assert.equal(csvErrorText(templates, { row: 2, field: "x", code: "new_code", message: "fallback" }), "fallback");
});
