import type { Locale } from "@/lib/config";

export type LegalKind = "terms" | "privacy" | "refund";

export interface LegalSection {
  h: string;
  p: string[];
}

/**
 * `draft` text is shown only off the production host (or with CONTENT_PREVIEW), with a draft banner.
 * The live site shows the "being prepared" stub until the owner supplies the text and marks it published.
 */
export interface LegalDoc {
  status: "draft" | "published";
  /** YYYY-MM-DD, shown once published. */
  updated: string | null;
  title: string;
  sections: LegalSection[];
}

export type LegalMode = "published" | "draft" | "stub";

/** Replaced by the billing address, rendered as an LTR mailto link. */
export const LEGAL_EMAIL = "{email}";
const EMAIL = LEGAL_EMAIL;

const REFUND: Record<Locale, LegalDoc> = {
  en: {
    status: "draft",
    updated: null,
    title: "Refund policy",
    sections: [
      {
        h: "The 5-minute guarantee",
        p: [
          "If the median first reply on WhatsApp leads Sabbaq handles in your first paid month is not under 5 minutes, we refund that month’s plan fee. It covers reply time, not sales.",
          "Only replies sent live count. A month spent entirely in shadow mode does not qualify, because in shadow mode your team approves each reply before it is sent.",
          "A lead that never received a reply counts as the slowest reply.",
        ],
      },
      {
        h: "How to claim",
        p: [
          `Write to ${EMAIL} from the workspace owner’s email and name the month. We check the reply times for that month. If the median was not under 5 minutes, we refund it through Paddle, our payment provider, to the original payment method.`,
        ],
      },
      {
        h: "What is not refunded",
        p: [
          "Extra conversations above your plan, Meta’s WhatsApp fees (Meta bills your brokerage directly), setup or integration fees, and any month after the first paid month.",
        ],
      },
      {
        h: "Cancelling",
        p: ["You can cancel from the billing page in the app. Your plan stays active until the end of the period you have paid for and is not renewed."],
      },
    ],
  },
  ar: {
    status: "draft",
    updated: null,
    title: "سياسة الاسترداد",
    sections: [
      {
        h: "ضمان الدقائق الخمس",
        p: [
          "إذا لم يكن وسيط أول رد على عملاء واتساب الذين يتولاهم سبّاق في أول شهر مدفوع أقل من 5 دقائق، نعيد رسوم الباقة لذلك الشهر. الضمان لزمن الرد، لا للمبيعات.",
          "تُحتسب الردود المرسلة فعلياً فقط. الشهر الذي يمضي بالكامل في وضع الظل لا يشمله الضمان، لأن فريقكم في وضع الظل يوافق على كل رد قبل إرساله.",
          "العميل الذي لم يتلقَّ رداً يُحتسب أبطأ رد.",
        ],
      },
      {
        h: "طريقة المطالبة",
        p: [
          `راسلونا على ${EMAIL} من بريد مالك مساحة العمل مع ذكر الشهر. نراجع أزمنة الرد لذلك الشهر، وإذا لم يكن الوسيط أقل من 5 دقائق نعيد المبلغ عبر Paddle، مزوّد الدفع لدينا، إلى وسيلة الدفع الأصلية.`,
        ],
      },
      {
        h: "ما لا يُسترد",
        p: [
          "المحادثات الإضافية فوق باقتكم، ورسوم واتساب من Meta (تصدر Meta فواتيرها لوكالتكم مباشرة)، ورسوم الإعداد أو الربط، وأي شهر بعد أول شهر مدفوع.",
        ],
      },
      {
        h: "الإلغاء",
        p: ["يمكنكم الإلغاء من صفحة الفوترة في التطبيق. تبقى باقتكم فعّالة حتى نهاية الفترة المدفوعة ولا تتجدد."],
      },
    ],
  },
};

const PENDING = (title: Record<Locale, string>): Record<Locale, LegalDoc> => ({
  en: { status: "draft", updated: null, title: title.en, sections: [] },
  ar: { status: "draft", updated: null, title: title.ar, sections: [] },
});

/** Terms and privacy text is the owner's (or a lawyer's) to write. Paste it here and set `published`. */
const DOCS: Record<LegalKind, Record<Locale, LegalDoc>> = {
  terms: PENDING({ en: "Terms of service", ar: "شروط الخدمة" }),
  privacy: PENDING({ en: "Privacy policy", ar: "سياسة الخصوصية" }),
  refund: REFUND,
};

export function legalDoc(kind: LegalKind, locale: Locale): LegalDoc {
  return DOCS[kind][locale];
}

export function legalMode(doc: Pick<LegalDoc, "status" | "sections">, host: { allowIndexing: boolean; contentPreview: boolean }): LegalMode {
  if (doc.sections.length === 0) return "stub";
  if (doc.status === "published") return "published";
  return !host.allowIndexing || host.contentPreview ? "draft" : "stub";
}

export const LEGAL_KINDS: LegalKind[] = ["terms", "privacy", "refund"];
