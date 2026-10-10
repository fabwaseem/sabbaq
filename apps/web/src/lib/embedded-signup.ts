/**
 * Facebook Login options for WhatsApp Embedded Signup.
 *
 * Matches Meta's current launch method: `config_id`, `response_type: code`,
 * `override_default_response_type`, and `sessionInfoVersion: "3"` so the
 * `WA_EMBEDDED_SIGNUP` message includes the WABA id (and, for Cloud API, the
 * phone number id). Coexistence sets `featureType` to
 * `whatsapp_business_app_onboarding`. v4 is selected by the Login for Business
 * configuration (`META_ES_CONFIG_ID`), not by a version field in this call.
 * https://developers.facebook.com/documentation/business-messaging/whatsapp/embedded-signup/implementation
 */
export type SignupMode = "coexistence" | "new";

export interface SignupSelection {
  phoneNumberId: string;
  wabaId: string;
  businessId?: string;
}

export function embeddedSignupOptions(configId: string, mode: SignupMode) {
  return {
    config_id: configId,
    response_type: "code" as const,
    override_default_response_type: true,
    extras:
      mode === "coexistence"
        ? { setup: {}, featureType: "whatsapp_business_app_onboarding", sessionInfoVersion: "3" }
        : { setup: {}, sessionInfoVersion: "3" },
  };
}

/**
 * Cloud API `FINISH` includes both ids. Coexistence's
 * `FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING` often includes only `waba_id`;
 * the API then lists the WABA's phone numbers.
 */
export function selectionReady(mode: SignupMode, selection: SignupSelection | null): boolean {
  if (!selection?.wabaId) return false;
  if (mode === "coexistence") return true;
  return Boolean(selection.phoneNumberId);
}
