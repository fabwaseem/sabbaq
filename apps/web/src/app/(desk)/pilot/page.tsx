export default function PilotPage() {
  return (
    <article className="rounded-3xl bg-navy text-white px-8 py-10 min-h-[640px] flex flex-col justify-between">
      <div>
        <p className="text-xs tracking-[0.22em] uppercase text-gold">30-day pilot</p>
        <h1 className="font-display text-6xl mt-3 leading-none">AED 990.</h1>
        <p className="text-2xl mt-4 max-w-3xl">
          On your own WhatsApp number. If the median first reply on leads we handle is not under 5 minutes, you get it back.
        </p>
      </div>
      <div className="grid md:grid-cols-3 gap-4 mt-10">
        <Point title="Days 1–7" body="Shadow mode. Nothing goes out until your agent taps Approve." />
        <Point title="Days 8–30" body="Live replies, qualification, routing, and viewings an agent confirms." />
        <Point title="Your account" body="The number, the Meta bill, and the data stay yours. No lock-in." />
      </div>
      <div className="mt-10 flex items-end justify-between gap-6">
        <p className="text-sm max-w-xl text-white/80">
          Meta charges about AED 0.0576 per reply to a UAE number after 1,000 free service messages. That is roughly AED 0.46 per lead conversation, billed by Meta, with no markup.
        </p>
        <div className="text-right">
          <div className="text-xs uppercase tracking-wide text-gold">Reply</div>
          <div className="font-display text-5xl">PILOT</div>
        </div>
      </div>
    </article>
  );
}

function Point({ title, body }: { title: string; body: string }) {
  return (
    <div className="rounded-2xl bg-white/10 p-4">
      <h2 className="font-display text-2xl">{title}</h2>
      <p className="text-sm mt-2 text-white/85">{body}</p>
    </div>
  );
}
