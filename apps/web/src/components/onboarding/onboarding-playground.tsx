"use client";

import { useRef, useState } from "react";
import type { Copy } from "@/lib/i18n";
import { fill } from "@/lib/onboarding";
import { cn } from "@/lib/utils";
import type { FieldError } from "./onboarding-profile";
import { deskJson } from "./onboarding-request";
import { btnPrimary, btnSecondary, inputClass } from "../ui";

interface PlaygroundReply {
  text: string;
  sources?: Array<{ chunkId: string; sourceId: string; title: string }>;
  grounding?: "ok" | "blocked";
}

interface PlaygroundTurn {
  replies: PlaygroundReply[];
  handoff: boolean;
  state: unknown;
}

interface Exchange {
  id: number;
  question: string;
  replies: PlaygroundReply[];
  handoff: boolean;
}

const MAX_TEXT = 1000;

function sourceTitles(reply: PlaygroundReply): string[] {
  return [...new Set((reply.sources ?? []).map((source) => source.title.trim()).filter(Boolean))];
}

export function KnowledgePlayground({ t }: { t: Copy }) {
  const m = t.onboarding.knowledge.playground;
  const errors = t.onboarding.errors;
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<FieldError | null>(null);
  const [exchanges, setExchanges] = useState<Exchange[]>([]);
  const state = useRef<unknown>(null);
  const counter = useRef(0);

  const ask = async () => {
    const question = text.trim();
    if (!question || busy) return;
    setBusy(true);
    setError(null);
    const result = await deskJson<PlaygroundTurn>("/api/desk/playground/turn", "POST", { text: question, ...(state.current ? { state: state.current } : {}) });
    setBusy(false);
    if (!result.ok) return setError(result.error);
    state.current = result.data.state;
    counter.current += 1;
    setExchanges((current) => [...current, { id: counter.current, question, replies: result.data.replies, handoff: result.data.handoff }]);
    setText("");
  };

  const reset = () => {
    state.current = null;
    setExchanges([]);
    setError(null);
  };

  return (
    <section id="playground" className="scroll-mt-4 rounded-lg border border-border bg-surface p-5" aria-labelledby="playground-title">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 id="playground-title" className="text-[15px] font-semibold">
            {m.title}
          </h2>
          <p className="mt-0.5 text-[13px] text-text-muted">{m.hint}</p>
        </div>
        {exchanges.length > 0 ? (
          <button type="button" className={btnSecondary} onClick={reset}>
            {m.reset}
          </button>
        ) : null}
      </div>

      <div className="mt-4 flex max-h-[420px] flex-col gap-3 overflow-y-auto rounded-md border border-border bg-surface-sunken p-3" aria-live="polite">
        {exchanges.length === 0 ? <p className="text-[13px] text-text-muted">{m.empty}</p> : null}
        {exchanges.map((exchange) => (
          <div key={exchange.id} className="flex flex-col gap-2">
            <div className="self-end rounded-lg bg-surface px-3 py-2 text-sm shadow-[inset_0_0_0_1px_var(--sb-border)]" dir="auto">
              <span className="sr-only">{m.you}: </span>
              {exchange.question}
            </div>
            {exchange.replies.map((reply, index) => {
              const titles = sourceTitles(reply);
              return (
                <div key={index} className="max-w-[85%] self-start rounded-lg bg-surface px-3 py-2 text-sm">
                  <span className="sr-only">{m.assistant}: </span>
                  <p className="whitespace-pre-wrap" dir="auto">
                    {reply.text}
                  </p>
                  {titles.length ? (
                    <p className="mt-1.5 text-[12px] text-text-muted">
                      {m.sources}: {titles.join(" · ")}
                    </p>
                  ) : null}
                  {reply.grounding === "blocked" ? <p className="mt-1 text-[12px] text-danger">{m.blocked}</p> : null}
                </div>
              );
            })}
            {exchange.handoff ? <p className="self-start text-[12px] font-medium text-text-muted">{m.handoff}</p> : null}
          </div>
        ))}
      </div>

      <form
        className="mt-3 flex gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          void ask();
        }}
      >
        <label htmlFor="playground-text" className="sr-only">
          {m.title}
        </label>
        <input
          id="playground-text"
          className={cn(inputClass, "min-w-0 flex-1")}
          dir="auto"
          value={text}
          maxLength={MAX_TEXT}
          placeholder={m.placeholder}
          aria-invalid={Boolean(error) || undefined}
          onChange={(event) => setText(event.target.value)}
        />
        <button type="submit" className={btnPrimary} disabled={busy || !text.trim()}>
          {busy ? m.sending : m.send}
        </button>
      </form>
      {error ? (
        <p role="alert" className="mt-2 text-[13px] text-danger">
          {fill(errors[error.code], { limit: error.limit ?? MAX_TEXT })}
        </p>
      ) : null}
    </section>
  );
}
