const EASTERN = "٠١٢٣٤٥٦٧٨٩۰۱۲۳۴۵۶۷۸۹";
const BIDI = /[\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/** Brand rule: Western digits 0-9, including inside Arabic sentences. */
export function westernDigits(value: string): string {
  return value.replace(/[٠-٩۰-۹]/g, (char) => {
    const index = EASTERN.indexOf(char);
    return String(index % 10);
  });
}

/** One-line preview: Western digits, no bidi controls, no line breaks. */
export function previewText(value: string): string {
  return westernDigits(value).replace(BIDI, "").replace(/\s+/g, " ").trim();
}
