import type { Locale } from "@/lib/config";
import { aed, siteNumbers } from "@/lib/site-numbers";
import { Check } from "./Icons";

const ui = {
  en: {
    demo: "Demo",
    shadow: "Shadow",
    live: "Live",
    draft: "Draft",
    approve: "Approve",
    sent: "Sent",
    audit: "Audit log",
    owner: "Owner",
    assistant: "Assistant",
    viewed: "Viewed a lead",
    saved: "Saved a draft",
    approved: "Approved the draft",
    transit: "In transit",
    secrets: "Secrets",
    backups: "Encrypted backups",
    email: "Forwarded email",
    from: "Bayut · new enquiry",
    listing: "2BR · Dubai Hills",
    reply: "WhatsApp reply",
    line: "Yes, the 2BR in Dubai Hills is still available.",
    meter: "Growth includes this many conversations. Emails go out at 80% and at 100%.",
  },
  ar: {
    demo: "عرض توضيحي",
    shadow: "الظل",
    live: "مباشر",
    draft: "مسودة",
    approve: "اعتماد",
    sent: "أُرسلت",
    audit: "سجل الوصول",
    owner: "المالك",
    assistant: "المساعد",
    viewed: "اطّلع على عميل",
    saved: "حفظ مسودة",
    approved: "اعتمد المسودة",
    transit: "أثناء النقل",
    secrets: "الأسرار",
    backups: "نسخ مشفّرة",
    email: "بريد محوّل",
    from: "بيوت · استفسار جديد",
    listing: "غرفتان · دبي هيلز",
    reply: "رد واتساب",
    line: "نعم، الشقة بغرفتين في دبي هيلز ما زالت متاحة.",
    meter: "النمو يشمل هذا العدد من المحادثات. يصل بريد عند 80% وعند 100%.",
  },
} as const;

function DemoTag({ locale }: { locale: Locale }) {
  return <span className="snippet-demo">{ui[locale].demo}</span>;
}

/** Sample access log. The rows are a demo, not a customer record. */
export function AuditLog({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  const rows = [
    ["09:14", copy.owner, copy.viewed],
    ["09:14", copy.assistant, copy.saved],
    ["09:15", copy.owner, copy.approved],
  ] as const;
  return (
    <figure className="card snippet audit">
      <figcaption>
        <DemoTag locale={locale} />
        <b>{copy.audit}</b>
      </figcaption>
      <ol>
        {rows.map(([time, who, what]) => (
          <li key={`${time}-${what}`}>
            <time className="tnum">{time}</time>
            <span>{who}</span>
            <em>{what}</em>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** The controls named on this page, drawn as a path rather than another sentence. */
export function AccessDiagram({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  const nodes = [
    ["TLS", copy.transit],
    ["AES-256", copy.secrets],
    ["EU", copy.backups],
  ] as const;
  return (
    <figure className="card snippet access" aria-hidden="true">
      <ol>
        {nodes.map(([mark, label], index) => (
          <li key={mark}>
            {index > 0 ? <i /> : null}
            <b className="tnum">{mark}</b>
            <span>{label}</span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** Shadow draft with an approve control, then the same reply marked sent. */
export function ShadowLive({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  return (
    <figure className="snippet pair">
      <figcaption>
        <DemoTag locale={locale} />
      </figcaption>
      <div className="vig">
        <span className="snippet-tag">{copy.shadow}</span>
        <div className="sb-bubble sb-bubble--ai sb-bubble--draft">
          <div className="sb-bubble__label">{copy.draft}</div>
          {copy.line}
        </div>
        <span className="snippet-approve">{copy.approve}</span>
      </div>
      <div className="vig">
        <span className="snippet-tag">{copy.live}</span>
        <div className="sb-bubble sb-bubble--ai">
          <div className="sb-bubble__label">{copy.assistant}</div>
          {copy.line}
          <div className="sb-bubble__meta">
            <time>21:14</time>
            <span className="tick is-read tick-on">✓✓</span>
          </div>
        </div>
        <span className="snippet-sent">
          <Check />
          {copy.sent}
        </span>
      </div>
    </figure>
  );
}

/** Forwarded portal email, then the WhatsApp reply from the home demo. */
export function PortalFlow({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  return (
    <figure className="snippet pair">
      <figcaption>
        <DemoTag locale={locale} />
      </figcaption>
      <div className="vig mail">
        <span className="snippet-tag">{copy.email}</span>
        <div className="mail-card">
          <b>{copy.from}</b>
          <span>{copy.listing}</span>
        </div>
      </div>
      <div className="vig">
        <span className="snippet-tag">{copy.reply}</span>
        <div className="sb-bubble sb-bubble--ai">
          <div className="sb-bubble__label">{copy.assistant}</div>
          {copy.line}
          <div className="sb-bubble__meta">
            <time>21:14</time>
            <span className="tick is-read tick-on">✓✓</span>
          </div>
        </div>
      </div>
    </figure>
  );
}

type ReportChip = { value: string; label: string; word?: boolean };

/** Illustrative weekly report. Figures come from the worked example on this page. */
export function WeeklyReport({ chips }: { chips: ReportChip[] }) {
  const [leads, reply, median, result] = chips;
  return (
    <article className="card report">
      <p className="report-median tnum">{median?.value}</p>
      <p className="report-label">{median?.label}</p>
      <ul>
        {[leads, reply, result].filter(Boolean).map((item) => (
          <li key={item.label}>
            <b className={item.word ? "word" : "tnum"}>{item.value}</b>
            <span>{item.label}</span>
          </li>
        ))}
      </ul>
    </article>
  );
}

/** The report's rows, in a sheet instead of a chip cloud. No sample figures. */
export function ReportSheet({ fields }: { fields: string[] }) {
  return (
    <ol className="card sheet">
      {fields.map((field) => (
        <li key={field} className={/median|وسيط/i.test(field) ? "is-on" : undefined}>
          {field}
        </li>
      ))}
    </ol>
  );
}

/** Published Growth allowance. The bar is the included amount, not a made-up usage. */
export function UsageMeter({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  const included = aed(siteNumbers.plans.growth.conversations);
  return (
    <figure className="usage">
      <figcaption>
        <DemoTag locale={locale} />
        <b className="tnum">{included}</b>
      </figcaption>
      <div className="usage-track" aria-hidden="true">
        <i />
        <span />
      </div>
      <p>{copy.meter}</p>
    </figure>
  );
}
