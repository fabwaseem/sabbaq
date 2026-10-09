import { paragraphDirection } from "@sabbaq/core/bidi";
import { FormattedText } from "./formatted-text";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/types";

export type BubbleRole = "in" | "ai" | "agent";
export type Tick = "none" | "sent" | "delivered" | "read";

const QUIET_SEND_REASONS = new Set(["opted_out", "no_whatsapp_connection", "window_closed_no_template"]);

/** A real WhatsApp send failure, not a quiet skip such as opt-out or a missing connection. */
export function isHardSendFailure(status: string, reason?: string | null): boolean {
  if (status === "failed") return true;
  if (status !== "not_sent") return false;
  return typeof reason === "string" && reason.length > 0 && !QUIET_SEND_REASONS.has(reason);
}

export function ChatBubble({
  message,
  role,
  label,
  tick = "none",
  draft = false,
  notSent = "not sent",
  sendFailed = "Send failed",
  originalDraft = "Original draft",
  earlier = "Earlier chat",
  outside = "Outside the 24-hour window",
  voiceLabel = "Voice note",
  sourcesLabel,
  groundingBlocked,
}: {
  message: ChatMessage;
  role: BubbleRole;
  label?: string;
  tick?: Tick;
  draft?: boolean;
  notSent?: string;
  sendFailed?: string;
  originalDraft?: string;
  earlier?: string;
  outside?: string;
  voiceLabel?: string;
  /** Shown only on the desk. The lead never sees sources. */
  sourcesLabel?: string;
  groundingBlocked?: string;
}) {
  const sourceTitles = sourcesLabel ? citedTitles(message.meta?.sources) : [];
  const voice = message.kind === "voice" || Boolean(message.meta?.voice);
  const hardFailure = !draft && message.status !== "draft" && isHardSendFailure(message.status, message.meta?.reason);
  const failureLabel = hardFailure ? sendFailed : notSent;
  const keptDraft = message.meta?.draft && message.meta.draft !== message.body ? message.meta.draft : "";
  const dir = paragraphDirection(message.body || voiceLabel);
  const time = new Date(message.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" });
  return (
    <div
      className={cn(
        "sb-bubble sb-rise",
        role === "in" && "sb-bubble--in",
        role === "ai" && "sb-bubble--ai",
        role === "agent" && "sb-bubble--agent",
        (draft || message.status === "draft") && "sb-bubble--draft",
      )}
      dir={dir}
      lang={dir === "rtl" ? "ar" : "en"}
    >
      {label ? <div className="sb-bubble__label">{label}</div> : null}
      {message.meta?.history ? <div className="mb-1 text-[11px] text-text-muted">{earlier}</div> : null}
      {voice ? <VoiceNote label={voiceLabel} /> : null}
      {message.body ? (
        <div className="whitespace-pre-wrap">
          <FormattedText text={message.body} />
        </div>
      ) : null}
      {message.status === "window_closed" ? <div className="mt-1 text-[11px] text-accent-text">{outside}</div> : null}
      {keptDraft ? (
        <div className="mt-1 text-[11px] text-text-muted">
          {originalDraft}: {keptDraft}
        </div>
      ) : null}
      {sourceTitles.length > 0 ? (
        <div className="mt-1 text-[11px] text-text-muted">
          {sourcesLabel}: {sourceTitles.join(" · ")}
        </div>
      ) : null}
      {groundingBlocked && message.meta?.grounding === "blocked" ? (
        <div className="mt-1 text-[11px] text-accent-text">{groundingBlocked}</div>
      ) : null}
      {message.status === "not_sent" || message.status === "failed" ? (
        <div className="mt-1 text-[11px] text-danger">
          {failureLabel}
          {message.meta?.reason ? ` · ${message.meta.reason}` : ""}
        </div>
      ) : null}
      <div className="sb-bubble__meta">
        {draft || message.status === "draft" || message.status === "not_sent" || message.status === "failed" ? (
          <span>{draft || message.status === "draft" ? notSent : failureLabel}</span>
        ) : (
          <>
            <time className="sb-ltr" dateTime={message.createdAt}>
              {time}
            </time>
            {tick === "sent" ? <span aria-hidden>✓</span> : null}
            {tick === "delivered" ? <span aria-hidden>✓✓</span> : null}
            {tick === "read" ? (
              <span className="sb-tick--read" aria-hidden>
                ✓✓
              </span>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export function citedTitles(sources: ReadonlyArray<{ title?: unknown }> | null | undefined): string[] {
  if (!Array.isArray(sources)) return [];
  const titles = sources.map((source) => (typeof source?.title === "string" ? source.title.trim() : "")).filter(Boolean);
  return [...new Set(titles)].slice(0, 4);
}

function VoiceNote({ label }: { label: string }) {
  const heights = [8, 14, 18, 10, 16, 7, 12, 15, 9, 13, 6];
  return (
    <div className="sb-voice sb-ltr" dir="ltr">
      <span className="sb-no-flip grid h-7 w-7 place-items-center rounded-full bg-inverse text-inverse-fg" aria-hidden>
        <svg viewBox="0 0 24 24" className="h-3.5 w-3.5 fill-current">
          <path d="M8 5v14l11-7z" />
        </svg>
      </span>
      <span className="bars" aria-hidden>
        {heights.map((height, index) => (
          <i key={index} style={{ height }} />
        ))}
      </span>
      <span className="font-mono text-[11px] text-chat-meta">{label}</span>
    </div>
  );
}

export function QuickReplies({
  labels,
  onPick,
}: {
  labels: string[];
  onPick?: (label: string, index: number) => void;
}) {
  const shown = labels.slice(0, 3);
  if (shown.length === 0) return null;
  return (
    <div className="sb-quick sb-rise">
      {shown.map((label, index) => (
        <button key={`${label}-${index}`} type="button" onClick={onPick ? () => onPick(label, index) : undefined}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function TypingDots({ label }: { label?: string }) {
  return (
    <div className="sb-bubble sb-bubble--ai sb-rise" aria-live="polite">
      {label ? <div className="sb-bubble__label">{label}</div> : null}
      <div className="sb-typing" aria-hidden>
        <span />
        <span />
        <span />
      </div>
    </div>
  );
}
