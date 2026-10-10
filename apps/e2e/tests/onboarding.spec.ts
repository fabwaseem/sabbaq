import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const shots = process.env.E2E_SCREENSHOT_DIR?.trim() || path.join(repoRoot, "tmp", "onboarding-e2e");
const stamp = Date.now().toString(36);
const ownerEmail = `owner-${stamp}@e2e.sabbaq.test`;
const agentEmail = `agent-${stamp}@e2e.sabbaq.test`;
const brokerage = `Harbour ${stamp}`;
const slug = `harbour-${stamp}`;
const password = "e2e-owner-pass";
const wabaId = "102938475610";
const phoneNumberId = "109876543210";
const systemToken = "EAAE2Esystemusertokenvalue";

async function shot(page: Page, name: string) {
  mkdirSync(shots, { recursive: true });
  await page.screenshot({ path: `${shots}/${name}.png`, fullPage: true });
}

test("signup, WhatsApp, admin connect, go-live, and an invited agent", async ({ page, browser, request }) => {
  await test.step("signup and workspace", async () => {
    await page.goto("/signup");
    await expect(page.getByRole("heading", { name: "Create your account" })).toBeVisible();
    await shot(page, "01-signup-en");
    await page.getByLabel("Email").fill(ownerEmail);
    await page.getByRole("textbox", { name: "Password" }).fill(password);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create account" }).click();
    await expect(page.getByRole("link", { name: /\/verify\// })).toBeVisible();
    await page.getByRole("link", { name: /\/verify\// }).click();
    const confirm = page.getByRole("button", { name: "Confirm email" });
    await expect(confirm).toBeVisible();
    await page.waitForLoadState("networkidle");
    await confirm.click();
    await expect(page.getByRole("heading", { name: "Set up your brokerage" })).toBeVisible();
    await page.getByLabel("Brokerage name").fill(brokerage);
    await page.getByLabel("Workspace address").fill(slug);
    await page.getByRole("checkbox").check();
    await page.getByRole("button", { name: "Create workspace" }).click();
    await expect(page.getByRole("heading", { name: "Brokerage profile" })).toBeVisible();
  });

  await test.step("profile and team", async () => {
    await expect(page.getByLabel("Legal name")).toBeVisible();
    await page.getByLabel("Legal name").fill(brokerage);
    await page.getByLabel("Brand name").fill(brokerage);
    await page.getByLabel("RERA / ORN licence number").fill("12345678");
    await page.getByRole("button", { name: /^\+/ }).first().click();
    await shot(page, "02-onboarding-profile-en");
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("heading", { name: "Team" })).toBeVisible();
    await page.getByLabel("Name", { exact: true }).fill("Layla Hassan");
    await page.getByLabel("WhatsApp number").fill("+971501110000");
    await page.getByRole("button", { name: "Add agent" }).click();
    await expect(page.getByRole("link", { name: "Fallback: Layla Hassan" })).toBeVisible();
    await page.getByLabel("Manager name").fill("Layla Hassan");
    await page.getByLabel("Manager WhatsApp").fill("+971502220000");
    await page.getByRole("checkbox", { name: "The approver is the manager" }).check();
    await page.getByRole("button", { name: "Save and continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Listings/ })).toBeVisible();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^AI knowledge/ })).toBeVisible();
    await page.getByRole("checkbox", { name: /Hand off anything/ }).check();
    await page.getByRole("button", { name: "Skip for now" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^WhatsApp/ })).toBeVisible();
  });

  await test.step("WhatsApp without Embedded Signup", async () => {
    const ask = page.getByTestId("whatsapp-ask-sabbaq");
    await expect(ask).toHaveText("Ask Sabbaq to connect your number.");
    await expect(page.getByRole("button", { name: /keep using the app/ })).toHaveCount(0);
    await shot(page, "03-whatsapp-ask-sabbaq-en");
    await page.getByRole("button", { name: "ع", exact: true }).click();
    await expect(ask).toHaveText("اطلب من سبّاق ربط رقمك.");
    await shot(page, "03-whatsapp-ask-sabbaq-ar");
    await page.getByRole("button", { name: "EN", exact: true }).click();
    await expect(ask).toHaveText("Ask Sabbaq to connect your number.");
  });

  await test.step("WhatsApp shows Embedded Signup when configured", async () => {
    const restarted = await request.post("http://127.0.0.1:3999/meta-es", { data: { configId: "4242424242" } });
    expect(restarted.ok()).toBeTruthy();
    await page.reload();
    await expect(page.getByRole("heading", { name: "Do leads already message this number in the WhatsApp Business app?" })).toBeVisible();
    await expect(page.getByRole("button", { name: /keep using the app/ })).toBeVisible();
    await expect(page.getByRole("button", { name: /use a new number/ })).toBeVisible();
    await expect(page.getByTestId("whatsapp-ask-sabbaq")).toHaveCount(0);
    await shot(page, "04-whatsapp-embedded-signup-en");
  });

  await test.step("admin connects the number and submits templates", async () => {
    await page.goto("http://127.0.0.1:3010/login");
    await page.getByLabel("Email").fill("admin@e2e.sabbaq.test");
    await page.getByRole("textbox", { name: "Password" }).fill("e2e-admin-password");
    await page.getByRole("button", { name: "Sign in" }).click();
    await expect(page).toHaveURL(/\/overview/);
    await page.goto(`http://127.0.0.1:3010/workspace-list?q=${encodeURIComponent(brokerage)}`);
    await page.getByRole("link", { name: brokerage }).click();
    await expect(page.getByRole("heading", { name: "WhatsApp" })).toBeVisible();
    await page.getByLabel("WABA id").fill(wabaId);
    await page.getByLabel("Phone number id").fill(phoneNumberId);
    await page.getByLabel("System-user token").fill(systemToken);
    await page.getByRole("button", { name: "Connect manually" }).click();
    await expect(page.getByText("+971 50 000 0000")).toBeVisible();
    await page.getByRole("button", { name: "Submit templates" }).click();
    await expect(page.getByText(/portal_lead_intro_v1 en \(PENDING/)).toBeVisible();
    await shot(page, "05-admin-templates-en");
  });

  await test.step("admin invoice plan and go live", async () => {
    await page.getByLabel("Plan").selectOption("growth");
    await page.getByLabel("Paid until").fill("2027-10-11");
    await page.getByRole("button", { name: "Set invoice plan" }).click();
    await expect(page.getByText(/growth · active · paid until 2027-10-11/)).toBeVisible();
    await page.getByRole("button", { name: "Go live" }).click();
    await expect(page.getByText(/shadow off/)).toBeVisible();
    await expect(page.getByText(/live since/)).toBeVisible();
    await shot(page, "06-admin-live-en");
  });

  await test.step("desk shows live", async () => {
    await page.goto("http://127.0.0.1:3000/onboarding/whatsapp");
    await expect(page.getByText("+971 50 000 0000").first()).toBeVisible();
    await page.getByRole("button", { name: "Mark complete and continue" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Plan/ })).toBeVisible();
    await expect(page.getByText("You are on the Growth plan.")).toBeVisible();
    await page.getByRole("button", { name: "Next", exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Go live/ })).toBeVisible();
    await page.getByRole("button", { name: "Start shadow mode" }).click();
    await expect(page.getByText("The assistant is live.")).toBeVisible();
    await page.getByRole("link", { name: "Open the desk" }).click();
    await expect(page).toHaveURL("http://127.0.0.1:3000/");
    await expect(page.getByRole("button", { name: "Shadow mode" })).toHaveAttribute("aria-pressed", "false");
    await shot(page, "07-desk-live-en");
  });

  await test.step("owner invites an agent who lands in the inbox", async () => {
    await page.goto("/users");
    await expect(page.getByRole("heading", { name: "People", exact: true })).toBeVisible();
    await page.getByLabel("Email").fill(agentEmail);
    await page.locator("label").filter({ hasText: /^Agent$/ }).click();
    await page.getByLabel("WhatsApp number").fill("+971503330000");
    await page.getByRole("button", { name: "Send invite" }).click();
    const link = page.getByLabel("Link");
    await expect(link).toBeVisible();
    const href = await link.inputValue();
    expect(href).toContain("/invite/");
    await shot(page, "08-invite-en");

    const agentContext = await browser.newContext();
    const agentPage = await agentContext.newPage();
    await agentPage.goto(href);
    await expect(agentPage.getByRole("heading", { name: "You're invited" })).toBeVisible();
    await shot(agentPage, "09-accept-invite-en");
    await agentPage.getByRole("textbox", { name: "Password" }).fill(password);
    await agentPage.getByRole("button", { name: "Set password" }).click();
    await expect(agentPage).toHaveURL("http://127.0.0.1:3000/");
    await expect(agentPage.getByRole("heading", { name: "No leads yet" })).toBeVisible();
    await expect(agentPage).not.toHaveURL(/onboarding/);
    await shot(agentPage, "10-agent-inbox-en");
    await agentContext.close();
  });
});
