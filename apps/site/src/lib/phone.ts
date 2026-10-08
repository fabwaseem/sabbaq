export async function parseAePhone(input: string): Promise<{ e164: string; international: string } | null> {
  const { parsePhoneNumberFromString } = await import("libphonenumber-js/min");
  const parsed = parsePhoneNumberFromString(input, "AE");
  if (!parsed?.isValid()) return null;
  return { e164: parsed.number, international: parsed.formatInternational() };
}
