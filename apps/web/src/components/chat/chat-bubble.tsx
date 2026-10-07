import { paragraphDirection } from "@awwal/core/bidi";
import { FormattedText } from "./formatted-text";
import { cn } from "@/lib/utils";
import type { ChatMessage } from "@/lib/types";

/**
 * One message in the inbox or on a phone.
 *
 * Adapted from Banowi's message bubble: outbound text is formatted the way
 * WhatsApp formats it, a voice note has a waveform instead of a bare file,
 * and an echo from the WhatsApp Business app is labelled as the agent's reply.
 */
export function ChatBubble({ message, mine }: { message: ChatMessage; mine: boolean }) {
  const voice = message.kind === "voice" || message.meta?.voice;
  const echo = Boolean(message.meta?.echo);
  const history = Boolean(message.meta?.history);
  return (
    <div
      className={cn("bubble", mine ? "out" : "in", message.status === "draft" && "draft")}
      dir={paragraphDirection(message.body)}
    >
      {echo ? <div className="text-[11px] font-semibold text-navy">Agent · WhatsApp Business app</div> : null}
      {history ? <div className="text-[11px] text-slate-500">Earlier chat</div> : null}
      {voice ? <VoicePill /> : null}
      <div className="whitespace-pre-wrap">
        <FormattedText text={message.body} />
      </div>
      {message.status === "draft" ? <div className="text-[11px] text-clay">Draft · shadow mode</div> : null}
      {message.status === "window_closed" ? (
        <div className="text-[11px] text-clay">Outside the 24-hour window</div>
      ) : null}
      <time>{new Date(message.createdAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</time>
    </div>
  );
}

function VoicePill() {
  return (
    <div className="voice-pill">
      <div className="voice-bars" aria-hidden>
        {[8, 14, 18, 10, 16, 7, 12, 15, 9].map((height, index) => (
          <span key={index} style={{ height }} />
        ))}
      </div>
      <span>Voice note</span>
    </div>
  );
}
