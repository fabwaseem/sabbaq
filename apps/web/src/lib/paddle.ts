const PADDLE_JS = "https://cdn.paddle.com/paddle/v2/paddle.js";

interface PaddleGlobal {
  Environment: { set(environment: string): void };
  Initialize(options: { token: string }): void;
  Checkout: {
    open(options: { transactionId: string; settings?: { displayMode?: "overlay"; locale?: string; successUrl?: string; theme?: "light" | "dark" } }): void;
  };
}

declare global {
  interface Window {
    Paddle?: PaddleGlobal;
  }
}

let loading: Promise<PaddleGlobal> | null = null;
let initializedWith = "";

function load(): Promise<PaddleGlobal> {
  if (window.Paddle) return Promise.resolve(window.Paddle);
  loading ??= new Promise<PaddleGlobal>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = PADDLE_JS;
    script.async = true;
    script.onload = () => (window.Paddle ? resolve(window.Paddle) : reject(new Error("Paddle.js did not load")));
    script.onerror = () => reject(new Error("Paddle.js did not load"));
    document.head.appendChild(script);
  }).catch((error: unknown) => {
    loading = null;
    throw error;
  });
  return loading;
}

/**
 * Opens the Paddle overlay for a server-made transaction. The success URL only brings the owner
 * back to /billing; the workspace turns paid when Paddle's webhook lands, not on return.
 */
export async function openPaddleCheckout(session: {
  transactionId: string;
  clientToken: string;
  environment: "sandbox" | "production";
  successUrl: string;
  locale: "en" | "ar";
}): Promise<void> {
  const paddle = await load();
  const key = `${session.environment}:${session.clientToken}`;
  if (initializedWith !== key) {
    if (session.environment === "sandbox") paddle.Environment.set("sandbox");
    paddle.Initialize({ token: session.clientToken });
    initializedWith = key;
  }
  paddle.Checkout.open({
    transactionId: session.transactionId,
    settings: { displayMode: "overlay", locale: session.locale, successUrl: session.successUrl },
  });
}
