export async function brokerageTitle(): Promise<string> {
  try {
    const response = await fetch(`${process.env.API_URL || "http://127.0.0.1:3001"}/v1/settings`, {
      headers: { "x-desk-key": process.env.DESK_INTERNAL_KEY || "dev-internal" },
      cache: "no-store",
    });
    if (!response.ok) return "Lead desk";
    const data = (await response.json()) as { brokerageName?: string };
    const name = data.brokerageName?.trim();
    return name ? `${name} Leads` : "Lead desk";
  } catch {
    return "Lead desk";
  }
}
