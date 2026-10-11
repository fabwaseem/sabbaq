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
  operator: "Sabbaq, Dubai, United Arab Emirates",
  operatorAr: "سبّاق، دبي، الإمارات العربية المتحدة",
  location: "Dubai, United Arab Emirates",
  locationAr: "دبي، الإمارات العربية المتحدة",
  areaServed: "Dubai, United Arab Emirates",
  contact: "Demo request form on this website",
  contactAr: "نموذج طلب العرض في هذا الموقع",
  /** Confirmed public profiles. Add new ones here. X is not listed. */
  sameAs: [
    "https://www.linkedin.com/company/getsabbaq/",
    "https://www.instagram.com/getsabbaq/",
    "https://www.youtube.com/@getsabbaq",
    "https://www.tiktok.com/@getsabbaq",
    "https://www.facebook.com/getsabbaq",
  ],
} as const;
