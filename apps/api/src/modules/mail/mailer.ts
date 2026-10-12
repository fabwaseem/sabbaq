export interface OutboundMail {
  to: string;
  subject: string;
  text: string;
}

export function redactEmail(email: string): string {
  const at = email.indexOf("@");
  if (at <= 0) return "***";
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

export function appOrigin(env: { APP_ORIGIN?: string } = process.env): string {
  const raw = (env.APP_ORIGIN ?? "").trim().replace(/\/$/, "");
  return raw || "http://127.0.0.1:3000";
}

export function inviteMail(input: { brokerage: string; link: string }): { subject: string; text: string } {
  const brokerage = input.brokerage.trim() || "your brokerage";
  return {
    subject: "You're invited to Sabbaq",
    text: `You're invited to ${brokerage} on Sabbaq.\n\nSet your password: ${input.link}\n\nThis link works once and expires in 7 days.`,
  };
}

/** An existing login was added to another workspace. Nothing to accept; it shows in their switcher. */
export function addedMail(input: { brokerage: string; link: string }): { subject: string; text: string } {
  const brokerage = input.brokerage.trim() || "a brokerage";
  return {
    subject: `You've been added to ${brokerage} on Sabbaq`,
    text: `You now have access to ${brokerage} on Sabbaq.\n\nSign in with your usual login and pick it from the workspace menu: ${input.link}\n\nIf you didn't expect this, tell the person who added you.`,
  };
}

export function resetMail(input: { link: string }): { subject: string; text: string } {
  return {
    subject: "Reset your Sabbaq password",
    text: `Reset your Sabbaq password: ${input.link}\n\nThis link works once and expires in 1 hour. If you didn't ask, you can ignore this email.`,
  };
}

export function verifyMail(input: { link: string; locale: "en" | "ar" }): { subject: string; text: string } {
  if (input.locale === "ar") {
    return {
      subject: "أكّد بريدك الإلكتروني في سبّاق",
      text: `أكّد بريدك الإلكتروني لفتح حسابك في سبّاق:\n${input.link}\n\nيعمل هذا الرابط مرة واحدة وتنتهي صلاحيته خلال 24 ساعة. لم تسجّل؟ تجاهل هذه الرسالة ولن يُنشأ أي حساب.`,
    };
  }
  return {
    subject: "Confirm your email for Sabbaq",
    text: `Confirm your email to open your Sabbaq account: ${input.link}\n\nThis link works once and expires in 24 hours. Didn't sign up? Ignore this email and no account will be created.`,
  };
}

export function magicMail(input: { link: string; locale: "en" | "ar" }): { subject: string; text: string } {
  if (input.locale === "ar") {
    return {
      subject: "رابط الدخول إلى سبّاق",
      text: `ادخل إلى سبّاق دون كلمة مرور:\n${input.link}\n\nيعمل هذا الرابط مرة واحدة وتنتهي صلاحيته خلال 15 دقيقة. إن لم تطلبه، تجاهل هذه الرسالة ولن يتغيّر شيء.`,
    };
  }
  return {
    subject: "Your Sabbaq sign-in link",
    text: `Sign in to Sabbaq without a password: ${input.link}\n\nThis link works once and expires in 15 minutes. If you didn't ask for it, ignore this email and nothing changes.`,
  };
}

/** Meta rejected the token or the brokerage removed Sabbaq. One mail per incident. */
export function tokenRevokedMail(input: { brand: string; link: string; locale: MailLocale }): { subject: string; text: string } {
  const brand = input.brand.trim() || "your brokerage";
  if (input.locale === "ar") {
    const name = input.brand.trim() || "وكالتك";
    return {
      subject: `${name}: انقطع اتصال واتساب`,
      text:
        `أوقفت ميتا الوصول إلى واتساب لـ ${name}. الرمز لم يعد صالحاً، لذلك لا يستطيع المساعد إرسال الردود.\n\n` +
        `أعد الربط من الإعدادات ← واتساب:\n${input.link}\n\n` +
        `لا يُحذف شيء. يعود الإرسال بعد إعادة الربط.`,
    };
  }
  return {
    subject: `${brand}: WhatsApp access was revoked`,
    text:
      `Meta revoked WhatsApp access for ${brand}. The token is no longer valid, so the assistant cannot send replies.\n\n` +
      `Reconnect it from Settings → WhatsApp:\n${input.link}\n\n` +
      `Nothing is deleted. Sending resumes after you reconnect.`,
  };
}

/** The owner's WhatsApp token runs out on a known day; Meta does not refresh it. */
export function tokenExpiryMail(input: { brand: string; number: string; daysLeft: number; link: string }): { subject: string; text: string } {
  const brand = input.brand.trim() || "your brokerage";
  const number = input.number.trim() || "your WhatsApp number";
  const when =
    input.daysLeft <= 0 ? "has expired" : input.daysLeft === 1 ? "expires tomorrow" : `expires in ${input.daysLeft} days`;
  return {
    subject: input.daysLeft <= 0 ? `${brand}: WhatsApp has stopped sending` : `${brand}: reconnect WhatsApp within ${input.daysLeft} days`,
    text:
      `The WhatsApp connection for ${number} ${when}. Meta does not renew it automatically.\n\n` +
      `Reconnect it here (about a minute, same number, nothing is lost): ${input.link}\n\n` +
      (input.daysLeft <= 0
        ? "Until you reconnect, the assistant can draft replies but cannot send them."
        : "Until then everything keeps working. After it lapses, the assistant can draft replies but cannot send them."),
  };
}

export function usageNoticeMail(input: {
  brand: string;
  threshold: number;
  usage: number;
  cap: number;
  trial: boolean;
  link: string;
}): { subject: string; text: string } {
  const brand = input.brand.trim() || "your brokerage";
  const reached = input.threshold >= 100;
  const next = input.trial
    ? "This trial includes that many lead conversations. Replies continue past it, and the trial is not charged for extra conversations."
    : "Leads past the allowance are still answered. Extra conversations are billed at AED 50 (USD 13.61) per 100 at the end of the month, or you can move to the next plan.";
  return {
    subject: reached
      ? `${brand}: you have used this month's ${input.cap} lead conversations`
      : `${brand}: ${input.threshold}% of this month's lead conversations used`,
    text:
      `${brand} has had ${input.usage} lead conversations this month, out of ${input.cap} included.\n\n` +
      `${reached ? next : "Nothing changes yet. This is a heads-up so the month end is not a surprise."}\n\n` +
      `See usage and plans: ${input.link}`,
  };
}

export type MailLocale = "en" | "ar";

export function mailLocale(value: unknown): MailLocale {
  return value === "ar" ? "ar" : "en";
}

/** After the verified owner creates the workspace. One line on what to do next, no sequence. */
export function welcomeMail(input: { brand: string; link: string; locale: MailLocale }): { subject: string; text: string } {
  const brand = input.brand.trim();
  if (input.locale === "ar") {
    const name = brand || "وكالتك";
    return {
      subject: `أهلاً بك في سبّاق، ${name}`,
      text:
        `حسابك في سبّاق جاهز.\n\n` +
        `أكمل الإعداد من حيث توقفت: الملف التعريفي، الفريق، العقارات، ثم واتساب. يحفظ كل خطوة تلقائياً:\n${input.link}\n\n` +
        `يعمل المساعد في وضع الظل أولاً: يكتب الردود وتوافق عليها أنت قبل إرسالها.`,
    };
  }
  const name = brand || "your brokerage";
  return {
    subject: `Welcome to Sabbaq, ${name}`,
    text:
      `Your Sabbaq workspace is ready.\n\n` +
      `Pick up setup where you left off: profile, team, listings, then WhatsApp. Each step saves as you go: ${input.link}\n\n` +
      `The assistant starts in shadow mode. It drafts replies and you approve them before anything is sent.`,
  };
}

/** 3 days and 1 day before `trialEndsAt`. */
export function trialEndingMail(input: {
  brand: string;
  daysLeft: 1 | 3;
  endsOn: string;
  link: string;
  locale: MailLocale;
}): { subject: string; text: string } {
  const brand = input.brand.trim();
  if (input.locale === "ar") {
    const name = brand || "وكالتك";
    const when = input.daysLeft === 1 ? "غداً" : "خلال 3 أيام";
    return {
      subject: `${name}: تنتهي الفترة التجريبية ${when}`,
      text:
        `تنتهي الفترة التجريبية لـ ${name} في سبّاق ${when} (${input.endsOn}).\n\n` +
        `لا تُخصم البطاقة قبل ذلك. وما لم تلغوا الاشتراك، تُفوتر الباقة التي اخترتموها عند انتهاء التجربة. لا يُحذف شيء. أداروا الاشتراك:\n${input.link}`,
    };
  }
  const name = brand || "your brokerage";
  const when = input.daysLeft === 1 ? "tomorrow" : "in 3 days";
  return {
    subject: `${name}: your Sabbaq trial ends ${when}`,
    text:
      `The Sabbaq trial for ${name} ends ${when} (${input.endsOn}).\n\n` +
      `Your card is not charged until then. Unless you cancel, the plan you subscribed to is billed when the trial ends. Nothing is deleted. Manage the subscription: ${input.link}`,
  };
}

/** Once, when the owner first starts shadow mode from the go-live step. */
export function goLiveMail(input: { brand: string; link: string; locale: MailLocale }): { subject: string; text: string } {
  const brand = input.brand.trim();
  if (input.locale === "ar") {
    const name = brand || "وكالتك";
    return {
      subject: `${name}: بدأ وضع الظل`,
      text:
        `بدأ سبّاق العمل في وضع الظل لـ ${name}.\n\n` +
        `عندما يراسلك عميل على واتساب، يكتب المساعد مسودة رد ويُسندها إلى الوكيل المناسب. راجع المسودات ووافق عليها من صندوق الوارد:\n${input.link}\n\n` +
        `لا يُرسل أي رد دون موافقتك حتى توقف وضع الظل بنفسك.`,
    };
  }
  const name = brand || "your brokerage";
  return {
    subject: `${name}: shadow mode has started`,
    text:
      `Sabbaq is now running in shadow mode for ${name}.\n\n` +
      `When a lead writes in on WhatsApp, the assistant drafts a reply and routes the lead to the right agent. Review and approve drafts in the inbox: ${input.link}\n\n` +
      `Nothing is sent without your approval until you turn shadow mode off.`,
  };
}

/** Links go out only by email in production. Elsewhere the API may hand the link back for local testing. */
export function mayRevealLink(env: { NODE_ENV?: string } = process.env): boolean {
  return env.NODE_ENV !== "production";
}

export function mailConfigured(env: { RESEND_API_KEY?: string; EMAIL_FROM?: string } = process.env): boolean {
  return Boolean((env.RESEND_API_KEY ?? "").trim() && (env.EMAIL_FROM ?? "").trim());
}

/** Sends through Resend when configured. Otherwise logs a redacted line and skips the link. */
export async function deliverAuthMail(
  message: OutboundMail,
  env: { RESEND_API_KEY?: string; EMAIL_FROM?: string } = process.env,
  log: (line: string) => void = (line) => console.info(line),
  fetchImpl: typeof fetch = fetch,
): Promise<{ emailed: boolean }> {
  const apiKey = (env.RESEND_API_KEY ?? "").trim();
  const from = (env.EMAIL_FROM ?? "").trim();
  if (!apiKey || !from) {
    log(`Sabbaq email not sent (RESEND_API_KEY or EMAIL_FROM unset) to ${redactEmail(message.to)} subject="${message.subject}"`);
    return { emailed: false };
  }
  const response = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${apiKey}`, "content-type": "application/json" },
    body: JSON.stringify({ from, to: [message.to], subject: message.subject, text: message.text }),
  });
  if (!response.ok) {
    log(`Sabbaq email failed for ${redactEmail(message.to)} subject="${message.subject}"`);
    return { emailed: false };
  }
  return { emailed: true };
}
