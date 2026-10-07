import { parsePhoneNumberFromString, type CountryCode } from "libphonenumber-js";

/**
 * Turns whatever a phone number looks like into what WhatsApp accepts.
 *
 * Ported from Banowi. Meta wants E.164 without a plus. A national number is
 * read with the brokerage country (AE for this desk) and rejected when it is
 * not a real number. International form is parsed as written.
 */
export function toWhatsappNumber(raw: string | null | undefined, defaultCountry?: string | null): string | null {
  if (!raw?.trim()) return null;
  const country = defaultCountry?.trim().toUpperCase();
  const parsed = parsePhoneNumberFromString(
    raw.trim(),
    country && /^[A-Z]{2}$/.test(country) ? (country as CountryCode) : undefined,
  );
  if (!parsed?.isValid()) return null;
  return parsed.number.replace(/^\+/, "");
}

export function formatPhone(raw: string | null | undefined, defaultCountry?: string | null): string {
  if (!raw?.trim()) return "";
  const country = defaultCountry?.trim().toUpperCase();
  const parsed = parsePhoneNumberFromString(
    raw.trim(),
    country && /^[A-Z]{2}$/.test(country) ? (country as CountryCode) : undefined,
  );
  return parsed?.isValid() ? parsed.formatInternational() : raw.trim();
}

/** Stored form is E.164 with a plus, so existing simulator phones stay stable. */
export function normalizePhone(input: string, defaultCountry = "AE"): string {
  const wa = toWhatsappNumber(input, defaultCountry) ?? toWhatsappNumber(`+${input.replace(/\D/g, "")}`, defaultCountry);
  if (wa) return `+${wa}`;
  const digits = input.replace(/\D/g, "");
  return digits ? `+${digits}` : input.trim();
}
