"use client";

import { useCallback, useEffect, useRef, useState } from "react";

/**
 * What Meta hands back when the brokerage finishes the popup.
 *
 * Ported from Banowi. The authorization code arrives through `FB.login` and
 * the chosen ids arrive as a `WA_EMBEDDED_SIGNUP` postMessage. Both are
 * required, and the code lives about 30 seconds, so the caller posts it
 * immediately. Coexistence extras ask Meta to keep the WhatsApp Business app
 * on the same number.
 */
export interface EmbeddedSignupResult {
  code: string;
  phoneNumberId: string;
  wabaId: string;
  businessId?: string;
}

interface SignupSelection {
  phoneNumberId: string;
  wabaId: string;
  businessId?: string;
}

interface FacebookSdk {
  init(options: { appId: string; cookie?: boolean; xfbml?: boolean; version: string }): void;
  login(
    callback: (response: { authResponse?: { code?: string } | null; status?: string }) => void,
    options: Record<string, unknown>,
  ): void;
}

declare global {
  interface Window {
    FB?: FacebookSdk;
    fbAsyncInit?: () => void;
  }
}

export type SignupMode = "coexistence" | "new";

const SELECTION_WAIT_MS = 2_000;
const SDK_ID = "facebook-jssdk";
const SDK_SRC = "https://connect.facebook.net/en_US/sdk.js";

export interface EmbeddedSignupConfig {
  available: boolean;
  appId: string | null;
  configId: string | null;
  apiVersion: string;
}

export function useEmbeddedSignup(config: EmbeddedSignupConfig | undefined) {
  const [sdkReady, setSdkReady] = useState(false);
  const [launching, setLaunching] = useState(false);
  const selection = useRef<SignupSelection | null>(null);
  const pending = useRef<{
    resolve: (result: EmbeddedSignupResult | null) => void;
    reject: (error: Error) => void;
  } | null>(null);

  useEffect(() => {
    if (!config?.available || !config.appId) return;

    function init() {
      window.FB?.init({
        appId: config!.appId as string,
        cookie: true,
        xfbml: false,
        version: config!.apiVersion || "v21.0",
      });
      setSdkReady(true);
    }

    if (window.FB) {
      init();
      return;
    }
    window.fbAsyncInit = init;
    if (!document.getElementById(SDK_ID)) {
      const script = document.createElement("script");
      script.id = SDK_ID;
      script.src = SDK_SRC;
      script.async = true;
      script.crossOrigin = "anonymous";
      document.body.appendChild(script);
    }
  }, [config]);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (!/^https:\/\/(www\.)?facebook\.com$/.test(event.origin)) return;
      let payload: { type?: string; event?: string; data?: Record<string, string> };
      try {
        payload = typeof event.data === "string" ? JSON.parse(event.data) : event.data;
      } catch {
        return;
      }
      if (payload?.type !== "WA_EMBEDDED_SIGNUP") return;
      if (payload.event === "FINISH" || payload.event?.startsWith("FINISH")) {
        selection.current = {
          phoneNumberId: payload.data?.phone_number_id ?? "",
          wabaId: payload.data?.waba_id ?? "",
          businessId: payload.data?.business_id,
        };
        return;
      }
      if (payload.event === "CANCEL") {
        selection.current = null;
        pending.current?.resolve(null);
        pending.current = null;
        return;
      }
      if (payload.event === "ERROR") {
        selection.current = null;
        const detail = payload.data?.error_message || payload.data?.error_id || "WhatsApp signup failed";
        pending.current?.reject(new Error(String(detail)));
        pending.current = null;
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, []);

  const launch = useCallback((mode: SignupMode = "coexistence"): Promise<EmbeddedSignupResult | null> => {
    if (!window.FB || !config?.configId) {
      return Promise.reject(new Error("The Facebook SDK is not loaded yet"));
    }
    if (pending.current) return Promise.reject(new Error("WhatsApp signup is already open"));
    selection.current = null;
    setLaunching(true);
    return new Promise<EmbeddedSignupResult | null>((resolve, reject) => {
      pending.current = { resolve, reject };
      window.FB!.login(
        (response) => {
          const code = response?.authResponse?.code;
          if (!code) {
            pending.current?.resolve(null);
            pending.current = null;
            return;
          }
          // The FINISH message can land just after the login callback.
          const started = Date.now();
          const settle = () => {
            if (!pending.current) return;
            if (selection.current?.phoneNumberId && selection.current?.wabaId) {
              pending.current.resolve({ code, ...selection.current });
              pending.current = null;
              return;
            }
            if (Date.now() - started >= SELECTION_WAIT_MS) {
              pending.current.reject(new Error("Signup finished without a WhatsApp number — please try again"));
              pending.current = null;
              return;
            }
            window.setTimeout(settle, 100);
          };
          settle();
        },
        {
          config_id: config.configId,
          response_type: "code",
          override_default_response_type: true,
          extras:
            mode === "coexistence"
              ? { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" }
              : { setup: {}, sessionInfoVersion: "3" },
        },
      );
    }).finally(() => setLaunching(false));
  }, [config]);

  return { sdkReady, launching, launch };
}
