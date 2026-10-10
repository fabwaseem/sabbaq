import { Logger } from "@nestjs/common";
import { accountError } from "./account";

export const SIGNUP_ABUSE = "SIGNUP_ABUSE";

const SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const SITEVERIFY_TIMEOUT_MS = 5_000;
const TOKEN_MAX = 2_048;

/** Widget `action` per form. A token minted for one form cannot be spent on another. */
export type TurnstileAction = "signup" | "magic" | "forgot" | "resend" | "google";

/** Well-known throwaway inbox providers. Subdomains of these are denied too. */
export const DISPOSABLE_DOMAINS: ReadonlySet<string> = new Set([
  "0-mail.com", "0815.ru", "0clickemail.com", "10minutemail.com", "10minutemail.net", "10minutemail.co.uk",
  "10minutemail.de", "10minutesmail.com", "20minutemail.com", "20minutemail.it", "33mail.com", "anonbox.net",
  "anonymbox.com", "antispam.de", "armyspy.com", "binkmail.com", "bobmail.info", "bofthew.com", "boximail.com",
  "bugmenot.com", "burnermail.io", "byom.de", "chacuo.net", "cool.fr.nf", "courriel.fr.nf", "cuvox.de",
  "dayrep.com", "deadaddress.com", "despam.it", "devnullmail.com", "dispostable.com", "discard.email",
  "discardmail.com", "discardmail.de", "dodgeit.com", "dodgit.com", "dropmail.me", "dudmail.com", "e4ward.com",
  "einrot.com", "email-fake.com", "emailfake.com", "emailisvalid.com", "emailondeck.com", "emailtemporanea.com",
  "emailtemporanea.net", "emailtemporar.ro", "emailwarden.com", "emltmp.com", "ephemail.net", "etranquil.com",
  "fakeinbox.com", "fakemail.net", "fakemailgenerator.com", "fastacura.com", "filzmail.com", "fleckens.hu",
  "getairmail.com", "getnada.com", "gishpuppy.com", "grr.la", "guerrillamail.biz", "guerrillamail.com",
  "guerrillamail.de", "guerrillamail.info", "guerrillamail.net", "guerrillamail.org", "guerrillamailblock.com",
  "gustr.com", "harakirimail.com", "hidemail.de", "hmamail.com", "hulapla.de", "imails.info", "inboxalias.com",
  "inboxbear.com", "inboxkitten.com", "incognitomail.com", "incognitomail.org", "instant-mail.de", "jetable.com",
  "jetable.fr.nf", "jetable.net", "jetable.org", "jourrapide.com", "kasmail.com", "killmail.com", "killmail.net",
  "klzlk.com", "kurzepost.de", "lhsdv.com", "lroid.com", "mail-temp.com", "mail-temporaire.fr", "mail.tm",
  "mail1a.de", "mail2rss.org", "mail4trash.com", "mailbidon.com", "mailcatch.com", "maildrop.cc", "maildu.de",
  "maileater.com", "mailexpire.com", "mailforspam.com", "mailfreeonline.com", "mailimate.com", "mailin8r.com",
  "mailinater.com", "mailinator.com", "mailinator.net", "mailinator.org", "mailinator2.com", "mailincubator.com",
  "mailme.lv", "mailmetrash.com", "mailmoat.com", "mailnator.com", "mailnesia.com", "mailnull.com", "mailpoof.com",
  "mailsac.com", "mailscrap.com", "mailshell.com", "mailslite.com", "mailtemp.info", "mailtothis.com",
  "mailzilla.com", "meltmail.com", "mintemail.com", "moakt.com", "mohmal.com", "monumentmail.com", "mt2015.com",
  "mvrht.com", "mytemp.email", "mytempemail.com", "mytrashmail.com", "nada.email", "neomailbox.com",
  "nepwk.com", "nervmich.net", "nervtmich.net", "netmails.net", "nobulk.com", "noclickemail.com", "nodezine.com",
  "nomail.xl.cx", "nomail2me.com", "nospam.ze.tc", "nospam4.us", "nospamfor.us", "nowmymail.com", "objectmail.com",
  "obobbo.com", "oneoffemail.com", "onewaymail.com", "owlpic.com", "pokemail.net", "pookmail.com",
  "proxymail.eu", "punkass.com", "putthisinyourspamdatabase.com", "quickinbox.com", "rcpt.at", "recode.me",
  "recursor.net", "rhyta.com", "rmqkr.net", "rppkn.com", "rtrtr.com", "s0ny.net", "safetymail.info",
  "sharklasers.com", "shieldemail.com", "shitmail.me", "shortmail.net", "sibmail.com", "skeefmail.com",
  "slaskpost.se", "slopsbox.com", "smashmail.de", "snakemail.com", "sneakemail.com", "sofimail.com",
  "sogetthis.com", "soodonims.com", "spam4.me", "spamavert.com", "spambob.com", "spambog.com", "spambox.us",
  "spamcero.com", "spamcorptastic.com", "spamday.com", "spamex.com", "spamfree24.com", "spamfree24.org",
  "spamgourmet.com", "spamhole.com", "spamify.com", "spaml.com", "spammotel.com", "spamobox.com", "spamspot.com",
  "spamthis.co.uk", "spamtroll.net", "speed.1s.fr", "spoofmail.de", "superrito.com", "suremail.info",
  "teleworm.us", "temp-mail.io", "temp-mail.org", "temp-mail.ru", "tempail.com", "tempemail.com", "tempemail.net",
  "tempinbox.co.uk", "tempinbox.com", "tempmail.com", "tempmail.de", "tempmail.dev", "tempmail.net",
  "tempmail.plus", "tempmail2.com", "tempmailaddress.com", "tempmailer.com", "tempmailo.com", "tempomail.fr",
  "temporarily.de", "temporaryemail.net", "temporaryforwarding.com", "temporaryinbox.com", "tempr.email",
  "tempthe.net", "thankyou2010.com", "thisisnotmyrealemail.com", "throam.com", "throwam.com", "throwawayemail.com",
  "throwawaymail.com", "tilien.com", "tmail.ws", "tmailinator.com", "tmpmail.net", "tmpmail.org", "toiea.com",
  "tradermail.info", "trash-amil.com", "trash-mail.at", "trash-mail.com", "trash-mail.de", "trash2009.com",
  "trashdevil.com", "trashemail.de", "trashmail.at", "trashmail.com", "trashmail.de", "trashmail.io",
  "trashmail.me", "trashmail.net", "trashmail.org", "trashmail.ws", "trashmailer.com", "trashymail.com",
  "trbvm.com", "trillianpro.com", "turual.com", "twinmail.de", "tyldd.com", "uggsrock.com", "upliftnow.com",
  "uroid.com", "veryrealemail.com", "vidchart.com", "viditag.com", "viewcastmedia.com", "vomoto.com",
  "vubby.com", "wasteland.rfc822.org", "webemail.me", "weg-werf-email.de", "wegwerf-emails.de", "wegwerfadresse.de",
  "wegwerfemail.com", "wegwerfemail.de", "wegwerfmail.de", "wegwerfmail.net", "wegwerfmail.org", "wh4f.org",
  "whyspam.me", "willselfdestruct.com", "winemaven.info", "wronghead.com", "wuzup.net", "wuzupmail.net",
  "xagloo.com", "xemaps.com", "xents.com", "xmaily.com", "xoxy.net", "yepmail.net", "yopmail.com", "yopmail.fr",
  "yopmail.net", "yourdomain.com", "ypmail.webarnak.fr.eu.org", "yuurok.com", "zehnminuten.de",
  "zehnminutenmail.de", "zetmail.com", "zippymail.info", "zoaxe.com", "zoemail.org", "zomg.info",
]);

export function emailDomain(email: string): string | null {
  const at = email.lastIndexOf("@");
  if (at < 1 || at === email.length - 1) return null;
  return email.slice(at + 1).trim().toLowerCase().replace(/\.+$/, "") || null;
}

/** Comma or whitespace separated, `@` and leading dots tolerated. */
export function parseDenyDomains(raw: string | undefined): Set<string> {
  const out = new Set<string>();
  for (const part of (raw ?? "").split(/[\s,;]+/)) {
    const domain = part.trim().toLowerCase().replace(/^[@.]+/, "").replace(/\.+$/, "");
    if (domain && domain.includes(".")) out.add(domain);
  }
  return out;
}

/** True for a denied domain or any subdomain of one. */
export function isDeniedDomain(email: string, extra: ReadonlySet<string> = new Set()): boolean {
  const domain = emailDomain(email);
  if (!domain) return false;
  const labels = domain.split(".");
  for (let i = 0; i < labels.length - 1; i++) {
    const suffix = labels.slice(i).join(".");
    if (DISPOSABLE_DOMAINS.has(suffix) || extra.has(suffix)) return true;
  }
  return false;
}

export interface SiteverifyResult {
  success?: unknown;
  action?: unknown;
  hostname?: unknown;
  "error-codes"?: unknown;
}

export type SiteverifyFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; json(): Promise<unknown> }>;

export interface SignupAbuseOptions {
  secret?: string;
  hostnames?: string[];
  denyDomains?: ReadonlySet<string>;
  /** With no secret: true refuses every token, false lets every request through (local dev, tests). */
  failClosed?: boolean;
  fetch?: SiteverifyFetch;
}

/**
 * Turnstile siteverify plus the disposable-domain list. Production with no
 * secret refuses new-account forms rather than shipping them open.
 */
export class SignupAbuse {
  private readonly log = new Logger(SignupAbuse.name);
  private readonly secret: string;
  private readonly hostnames: Set<string>;
  private readonly denyDomains: ReadonlySet<string>;
  private readonly failClosed: boolean;
  private readonly fetcher: SiteverifyFetch;
  private warned = false;

  constructor(options: SignupAbuseOptions = {}) {
    this.secret = (options.secret ?? "").trim();
    this.hostnames = new Set((options.hostnames ?? []).map((host) => host.trim().toLowerCase()).filter(Boolean));
    this.denyDomains = options.denyDomains ?? new Set();
    this.failClosed = options.failClosed ?? false;
    this.fetcher = options.fetch ?? ((url, init) => fetch(url, init));
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): SignupAbuse {
    return new SignupAbuse({
      secret: env.TURNSTILE_SECRET_KEY,
      hostnames: (env.TURNSTILE_HOSTNAMES ?? "").split(","),
      denyDomains: parseDenyDomains(env.SIGNUP_EMAIL_DENY_DOMAINS),
      failClosed: env.NODE_ENV === "production",
    });
  }

  get enabled(): boolean {
    return Boolean(this.secret);
  }

  deniedEmail(email: string): boolean {
    return isDeniedDomain(email, this.denyDomains);
  }

  /** Deny list, extra domains, or an allowlist miss. The caller keeps the generic signup response. */
  blockedEmail(email: string, gate?: { allowlist?: string | null; denylist?: string | null }): boolean {
    if (this.deniedEmail(email) || isDeniedDomain(email, parseDenyDomains(gate?.denylist ?? undefined))) return true;
    const allow = parseDenyDomains(gate?.allowlist ?? undefined);
    if (allow.size === 0) return false;
    const domain = emailDomain(email);
    return !domain || !allow.has(domain);
  }

  /** Throws a 400 `captcha_failed` unless Cloudflare accepts the token for this action. */
  async assertHuman(token: unknown, action: TurnstileAction | readonly TurnstileAction[], ip?: string): Promise<void> {
    if (!(await this.verify(token, action, ip))) {
      throw accountError("captcha_failed", "Complete the human check and try again.");
    }
  }

  async verify(token: unknown, allowed: TurnstileAction | readonly TurnstileAction[], ip?: string): Promise<boolean> {
    const actions: readonly string[] = typeof allowed === "string" ? [allowed] : allowed;
    const action = actions.join("|");
    if (!this.secret) {
      if (!this.failClosed) return true;
      if (!this.warned) {
        this.warned = true;
        this.log.error("TURNSTILE_SECRET_KEY is not set; refusing public signup forms.");
      }
      return false;
    }
    const value = typeof token === "string" ? token.trim() : "";
    if (!value || value.length > TOKEN_MAX) return false;
    const form = new URLSearchParams({ secret: this.secret, response: value });
    if (ip && ip !== "unknown") form.set("remoteip", ip);
    let result: SiteverifyResult;
    try {
      const response = await this.fetcher(SITEVERIFY_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: form.toString(),
        signal: AbortSignal.timeout(SITEVERIFY_TIMEOUT_MS),
      });
      if (!response.ok) {
        this.log.warn(`Turnstile siteverify returned HTTP error for ${action}`);
        return false;
      }
      result = ((await response.json()) ?? {}) as SiteverifyResult;
    } catch (error) {
      this.log.warn(`Turnstile siteverify failed for ${action}: ${error instanceof Error ? error.message : "unknown"}`);
      return false;
    }
    if (result.success !== true) return false;
    if (typeof result.action === "string" && result.action && !actions.includes(result.action)) return false;
    if (this.hostnames.size > 0) {
      const host = typeof result.hostname === "string" ? result.hostname.toLowerCase() : "";
      if (!this.hostnames.has(host)) return false;
    }
    return true;
  }
}
