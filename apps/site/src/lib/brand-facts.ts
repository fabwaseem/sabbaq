/**
 * Single source for the public brand facts used by metadata, schema and llms.txt.
 * Prices and product claims elsewhere on the site stay in the page copy.
 */
export const brand = {
  name: "Sabbaq",
  nameAr: "سبّاق",
  slogan: "Not one enquiry left unanswered.",
  sloganAr: "ولا استفسار بلا رد.",
  description:
    "WhatsApp lead desk for Dubai real-estate brokerages. It replies to portal enquiries in Arabic or English, qualifies the lead, and hands it to an agent.",
  descriptionAr:
    "مكتب استقبال استفسارات واتساب لوكالات العقارات في دبي. يرد على استفسارات البوابات بالعربية أو الإنجليزية، ويؤهّل العميل، ويحيله إلى وكيل.",
  audience: "Dubai real-estate brokerages",
  audienceAr: "وكالات العقارات في دبي",
  location: "Dubai, United Arab Emirates",
  locationAr: "دبي، الإمارات العربية المتحدة",
  contact: "Demo request form on this website",
  contactAr: "نموذج طلب العرض في هذا الموقع",
  /** Confirmed public profiles. Add new ones here. X is not listed. */
  sameAs: [
    "https://www.linkedin.com/company/getsabbaq/",
    "https://www.instagram.com/getsabbaq/",
    "https://www.youtube.com/@getsabbaq",
    "https://www.tiktok.com/@getsabbaq",
    "https://www.facebook.com/profile.php?id=61595081197455",
  ],
} as const;

export const pilotOffer = {
  name: "30-day pilot",
  price: "990",
  priceCurrency: "AED",
  description: "30 days on one WhatsApp number, up to 10 agents. Excludes VAT and Meta message fees.",
} as const;
