import { paddleConfig, type PaddleConfig } from "../common/config";

const PADDLE_TIMEOUT_MS = 10_000;

/** Free for 7 days, and a card is required. A missing `requires_payment_method` defaults to required. */
function isFreeCardTrial(value: unknown): boolean {
  if (!value || typeof value !== "object") return false;
  const trial = value as { interval?: unknown; frequency?: unknown; requires_payment_method?: unknown; unit_price?: unknown };
  return trial.interval === "day" && trial.frequency === 7 && trial.requires_payment_method !== false && trial.unit_price == null;
}

export class PaddleError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
    this.name = "PaddleError";
  }
}

/** The few Paddle Billing calls the API makes. The API key never leaves the server. */
export class PaddleClient {
  constructor(
    private readonly config: PaddleConfig = paddleConfig(),
    private readonly fetchImpl?: typeof fetch,
  ) {}

  /** A customer for this email. Paddle refuses duplicates with the existing id, which we reuse. */
  async createCustomer(email: string, name?: string): Promise<string> {
    try {
      const data = await this.call<{ id?: unknown }>("POST", "/customers", { email, ...(name?.trim() ? { name: name.trim().slice(0, 200) } : {}) });
      if (typeof data.id !== "string" || !data.id) throw new PaddleError(502, "bad_response", "Paddle returned no customer id");
      return data.id;
    } catch (error) {
      if (error instanceof PaddleError && error.code === "customer_already_exists") {
        const existing = error.message.match(/\bctm_[a-z0-9]+\b/i)?.[0];
        if (existing) return existing;
      }
      throw error;
    }
  }

  /**
   * A draft transaction the overlay opens. The catalog price is given a free 7-day trial that
   * requires a card, so checkout saves the card and Paddle charges nothing until day 8.
   * `customData` comes back on every webhook for it.
   */
  async createTransaction(input: { priceId: string; customerId: string; customData: Record<string, string> }): Promise<{ id: string }> {
    await this.ensureFreeCardTrial(input.priceId);
    const data = await this.call<{ id?: unknown }>("POST", "/transactions", {
      items: [{ price_id: input.priceId, quantity: 1 }],
      customer_id: input.customerId,
      custom_data: input.customData,
      collection_mode: "automatic",
    });
    if (typeof data.id !== "string" || !data.id) throw new PaddleError(502, "bad_response", "Paddle returned no transaction id");
    return { id: data.id };
  }

  /** The catalog price must bill nothing for 7 days and still collect a card. */
  private async ensureFreeCardTrial(priceId: string): Promise<void> {
    if (!/^pri_[A-Za-z0-9_]{1,80}$/.test(priceId)) throw new PaddleError(400, "invalid_price", "Not a Paddle price id");
    const data = await this.call<{ trial_period?: unknown }>("GET", `/prices/${priceId}`);
    if (isFreeCardTrial(data.trial_period)) return;
    await this.call("PATCH", `/prices/${priceId}`, {
      trial_period: { interval: "day", frequency: 7, requires_payment_method: true, unit_price: null },
    });
  }

  /** A short-lived, authenticated customer-portal link. Scoped to the customer we pass, never one the client names. */
  async createPortalSession(customerId: string, subscriptionIds: string[]): Promise<{ url: string }> {
    if (!/^ctm_[A-Za-z0-9]+$/.test(customerId)) throw new PaddleError(400, "invalid_customer", "Not a Paddle customer id");
    const data = await this.call<{ urls?: { general?: { overview?: unknown } } }>("POST", `/customers/${customerId}/portal-sessions`, {
      subscription_ids: subscriptionIds.filter((id) => /^sub_[A-Za-z0-9]+$/.test(id)),
    });
    const url = data.urls?.general?.overview;
    if (typeof url !== "string" || !/^https:\/\//.test(url)) throw new PaddleError(502, "bad_response", "Paddle returned no portal link");
    return { url };
  }

  /** One-time charge on an existing subscription, billed now against the saved payment method. */
  async chargeSubscription(subscriptionId: string, item: { priceId: string; quantity: number }): Promise<void> {
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new PaddleError(400, "invalid_subscription", "Not a Paddle subscription id");
    await this.call("POST", `/subscriptions/${subscriptionId}/charge`, {
      effective_from: "immediately",
      items: [{ price_id: item.priceId, quantity: item.quantity }],
    });
  }

  async getSubscription(subscriptionId: string): Promise<{ status: string; priceId: string | null }> {
    if (!/^sub_[A-Za-z0-9]+$/.test(subscriptionId)) throw new PaddleError(400, "invalid_subscription", "Not a Paddle subscription id");
    const data = await this.call<{ status?: unknown; items?: Array<{ price?: { id?: unknown } }> }>("GET", `/subscriptions/${subscriptionId}`);
    const price = data.items?.[0]?.price?.id;
    return { status: typeof data.status === "string" ? data.status : "", priceId: typeof price === "string" ? price : null };
  }

  private async call<T>(method: "GET" | "POST" | "PATCH", path: string, body?: unknown): Promise<T> {
    const response = await (this.fetchImpl ?? fetch)(`${this.config.apiBase}${path}`, {
      method,
      headers: { Authorization: `Bearer ${this.config.apiKey}`, "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(PADDLE_TIMEOUT_MS),
    });
    const payload = (await response.json().catch(() => null)) as { data?: T; error?: { code?: unknown; detail?: unknown } } | null;
    if (!response.ok) {
      const code = typeof payload?.error?.code === "string" ? payload.error.code : `http_${response.status}`;
      const detail = typeof payload?.error?.detail === "string" ? payload.error.detail.slice(0, 300) : `HTTP ${response.status}`;
      throw new PaddleError(response.status, code, detail);
    }
    if (!payload?.data) throw new PaddleError(502, "bad_response", "Paddle returned no data");
    return payload.data;
  }
}
