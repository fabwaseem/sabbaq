import type { Locale } from "@/lib/config";
import { aed, siteNumbers } from "@/lib/site-numbers";
import { Arrow, Badge, Check, Lock, User, WhatsApp } from "../Icons";
import { Rich } from "./Rich";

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
    buyer: "Hi, is the 2BR in Dubai Hills still available?",
    line: "Yes, the 2BR in Dubai Hills is still available.",
    handoff: "Perfect. I’m passing you to Omar, our Dubai Hills specialist.",
    lead: "Lead",
    whatsapp: "WhatsApp",
    sabbaq: "Sabbaq",
    encrypted: "Encrypted",
    agent: "Agent",
    meter: "Growth includes this many conversations. Emails go out at 80% and at 100%.",
    demoData: "Demo data",
    median: "Median first reply",
    under5: "Under-5-minute share",
    leads: "Leads",
    replyRate: "Reply rate",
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
    buyer: "مرحباً، هل الشقة بغرفتين في دبي هيلز ما زالت متاحة؟",
    line: "نعم، الشقة بغرفتين في دبي هيلز ما زالت متاحة.",
    handoff: "ممتاز. سأحيلك إلى عمر، المختص بدبي هيلز.",
    lead: "عميل",
    whatsapp: "واتساب",
    sabbaq: "سبّاق",
    encrypted: "مشفّر",
    agent: "وكيل",
    meter: "النمو يشمل هذا العدد من المحادثات. يصل بريد عند 80% وعند 100%.",
    demoData: "بيانات توضيحية",
    median: "وسيط الرد الأول",
    under5: "حصة الرد خلال 5 دقائق",
    leads: "العملاء",
    replyRate: "نسبة الرد",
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

/** Lead to agent, with Sabbaq encrypting the hop in the middle. */
export function AccessDiagram({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  const nodes = [
    { key: "lead", icon: <User />, title: copy.lead },
    { key: "wa", icon: <WhatsApp />, title: copy.whatsapp },
    { key: "sabbaq", icon: <Lock />, title: copy.sabbaq, note: copy.encrypted },
    { key: "agent", icon: <Badge />, title: copy.agent },
  ] as const;
  return (
    <figure className="card snippet access" aria-hidden="true">
      <ol>
        {nodes.map((node, index) => (
          <li key={node.key}>
            {index > 0 ? <Arrow className="ic flip join" /> : null}
            <span className="flow-step">
              {node.icon}
              <b>{node.title}</b>
              {"note" in node ? <small>{node.note}</small> : null}
            </span>
          </li>
        ))}
      </ol>
    </figure>
  );
}

function ChatBubble({
  kind,
  label,
  text,
  time,
  read,
}: {
  kind: "in" | "ai" | "draft";
  label?: string;
  text: string;
  time: string;
  read?: boolean;
}) {
  const classes = kind === "draft" ? "sb-bubble sb-bubble--ai sb-bubble--draft" : `sb-bubble sb-bubble--${kind}`;
  return (
    <div className={classes}>
      {label ? <div className="sb-bubble__label">{label}</div> : null}
      <Rich html={text} />
      <div className="sb-bubble__meta">
        <time>{time}</time>
        {read ? <span className="tick is-read tick-on">✓✓</span> : null}
      </div>
    </div>
  );
}

/** Shadow draft with an approve control, then the same thread marked sent. */
export function ShadowLive({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  return (
    <figure className="snippet pair">
      <div className="vig">
        <div className="vig-top">
          <DemoTag locale={locale} />
          <span className="snippet-tag">{copy.shadow}</span>
        </div>
        <ChatBubble kind="in" text={copy.buyer} time="21:14" />
        <ChatBubble kind="draft" label={copy.draft} text={copy.line} time="21:14" />
        <ChatBubble kind="draft" label={copy.draft} text={copy.handoff} time="21:15" />
        <span className="snippet-approve">{copy.approve}</span>
      </div>
      <div className="vig">
        <div className="vig-top">
          <span className="snippet-tag">{copy.live}</span>
        </div>
        <ChatBubble kind="in" text={copy.buyer} time="21:14" />
        <ChatBubble kind="ai" label={copy.assistant} text={copy.line} time="21:14" read />
        <ChatBubble kind="ai" label={copy.assistant} text={copy.handoff} time="21:15" read />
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
      <div className="vig mail">
        <div className="vig-top">
          <DemoTag locale={locale} />
          <span className="snippet-tag">{copy.email}</span>
        </div>
        <div className="mail-card">
          <b>{copy.from}</b>
          <span>{copy.listing}</span>
        </div>
      </div>
      <div className="vig">
        <div className="vig-top">
          <span className="snippet-tag">{copy.reply}</span>
        </div>
        <ChatBubble kind="in" text={copy.buyer} time="21:14" />
        <ChatBubble kind="ai" label={copy.assistant} text={copy.line} time="21:14" read />
      </div>
    </figure>
  );
}

type ReportChip = { value: string; label: string; word?: boolean };

/** Illustrative weekly report. Figures come from the worked example on this page. */
export function WeeklyReport({ chips, notes = [] }: { chips: ReportChip[]; notes?: string[] }) {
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
      {notes.length ? (
        <ul className="report-notes">
          {notes.map((line) => (
            <li key={line}>{line}</li>
          ))}
        </ul>
      ) : null}
    </article>
  );
}

/**
 * Weekly-report preview. Figures are labelled demo data from the worked example
 * on this page (120 leads, median 0:04, four of the five sample replies under 5:00).
 * Reply rate is illustrative and is not a customer result.
 */
export function ReportSheet({ locale, fields }: { locale: Locale; fields: string[] }) {
  const copy = ui[locale];
  const rows = [
    { label: fields.find((field) => /^(Leads|العملاء)$/.test(field)) ?? copy.leads, value: "120" },
    { label: copy.median, value: "0:04" },
    { label: copy.under5, value: "80%" },
    { label: copy.replyRate, value: "96%" },
  ];
  return (
    <figure className="card sheet">
      <figcaption>
        <span className="snippet-demo">{copy.demoData}</span>
      </figcaption>
      <ol>
        {rows.map((row) => (
          <li key={row.label}>
            <span>{row.label}</span>
            <b>
              <bdi>{row.value}</bdi>
            </b>
          </li>
        ))}
      </ol>
    </figure>
  );
}

/** Demo fill against the published Growth allowance. 640 is sample data, not a customer. */
export function UsageMeter({ locale }: { locale: Locale }) {
  const copy = ui[locale];
  const included = aed(siteNumbers.plans.growth.conversations);
  const used = aed(640);
  return (
    <figure className="usage">
      <figcaption>
        <span className="snippet-demo">{copy.demoData}</span>
        <b className="tnum">
          <bdi>
            {used} / {included}
          </bdi>
        </b>
      </figcaption>
      <div className="usage-track" aria-hidden="true">
        <i />
        <span />
      </div>
      <p>{copy.meter}</p>
    </figure>
  );
}
