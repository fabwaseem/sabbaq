import { productMode } from "@sabbaq/core";

const API = process.env.API_URL || "http://127.0.0.1:3001";

async function loadBrokerageName(): Promise<string | null> {
  try {
    const response = await fetch(`${API}/v1/settings`, {
      headers: { "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal" },
      cache: "no-store",
    });
    if (!response.ok) return null;
    const data = (await response.json()) as { brokerageName?: string };
    const name = data.brokerageName?.trim();
    return name || null;
  } catch {
    return null;
  }
}

export async function brokerageName(): Promise<string> {
  if (productMode()) return "Sabbaq";
  return (await loadBrokerageName()) ?? "Sabbaq";
}

/** Page title leads with the brokerage. Fallback is the product name. */
export async function brokerageTitle(section = "Leads"): Promise<string> {
  if (productMode()) return "Sabbaq";
  const name = await loadBrokerageName();
  return name ? `${name} · ${section}` : "Sabbaq";
}
