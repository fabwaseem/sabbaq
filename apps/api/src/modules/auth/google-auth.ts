import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";
import { resolveSessionSecret } from "@sabbaq/core";
import { accountError } from "../workspace/account";
import { appOrigin } from "../mail/mailer";

export const GOOGLE_AUTH = "GOOGLE_AUTH";

const AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN_URL = "https://oauth2.googleapis.com/token";
const ISSUERS = new Set(["accounts.google.com", "https://accounts.google.com"]);
export const GOOGLE_STATE_TTL_MS = 10 * 60 * 1000;
const CLOCK_SKEW_SEC = 60;
const EXCHANGE_TIMEOUT_MS = 8_000;

export interface GoogleConfig {
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}

/** Null until both the client id and secret exist. The button stays hidden then. */
export function googleConfig(env: NodeJS.ProcessEnv = process.env): GoogleConfig | null {
  const clientId = env.GOOGLE_CLIENT_ID?.trim() ?? "";
  const clientSecret = env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
  if (!clientId || !clientSecret) return null;
  const redirectUri = env.GOOGLE_REDIRECT_URI?.trim() || `${appOrigin(env)}/auth/google/callback`;
  return { clientId, clientSecret, redirectUri };
}

interface StatePayload {
  state: string;
  verifier: string;
  nonce: string;
  exp: number;
  invite?: string;
}

const INVITE_TOKEN = /^[A-Za-z0-9_-]{20,128}$/;

function stateKey(secret: string): Buffer {
  return createHmac("sha256", secret).update("google-oauth-state").digest();
}

function fixedEqual(left: string, right: string): boolean {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export function signGoogleState(payload: StatePayload, secret: string): string {
  const body = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const sig = createHmac("sha256", stateKey(secret)).update(body).digest("hex");
  return `g1.${body}.${sig}`;
}

export function readGoogleState(blob: unknown, secret: string, now = Date.now()): StatePayload | null {
  if (typeof blob !== "string" || blob.length > 2_048 || !blob.startsWith("g1.")) return null;
  const [, body, sig] = blob.split(".");
  if (!body || !sig) return null;
  const expected = createHmac("sha256", stateKey(secret)).update(body).digest("hex");
  if (!fixedEqual(expected, sig)) return null;
  try {
    const parsed = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as Partial<StatePayload>;
    if (typeof parsed.exp !== "number" || parsed.exp < now) return null;
    if (typeof parsed.state !== "string" || typeof parsed.verifier !== "string" || typeof parsed.nonce !== "string") return null;
    if (!parsed.state || !parsed.verifier || !parsed.nonce) return null;
    if (parsed.invite !== undefined && (typeof parsed.invite !== "string" || !INVITE_TOKEN.test(parsed.invite))) return null;
    return {
      state: parsed.state,
      verifier: parsed.verifier,
      nonce: parsed.nonce,
      exp: parsed.exp,
      ...(parsed.invite ? { invite: parsed.invite } : {}),
    };
  } catch {
    return null;
  }
}

export interface GoogleIdentity {
  sub: string;
  email: string;
  emailVerified: boolean;
}

type TokenFetch = (url: string, init: RequestInit) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;

export interface GoogleAuthOptions {
  config: GoogleConfig | null;
  secret?: string;
  fetch?: TokenFetch;
  now?: () => number;
  random?: (bytes: number) => string;
}

function failed(): never {
  throw accountError("google_failed", "Google sign-in failed. Try again.");
}

/**
 * Authorization-code flow with PKCE. The state, PKCE verifier, and nonce ride
 * in one HMAC-signed blob that the dashboard keeps in an httpOnly cookie, so
 * the API stays stateless and a forged or swapped callback is refused.
 */
export class GoogleAuth {
  private readonly config: GoogleConfig | null;
  private readonly secret: string;
  private readonly fetcher: TokenFetch;
  private readonly now: () => number;
  private readonly random: (bytes: number) => string;

  constructor(options: GoogleAuthOptions) {
    this.config = options.config;
    this.secret = options.secret ?? "";
    this.fetcher = options.fetch ?? ((url, init) => fetch(url, init));
    this.now = options.now ?? (() => Date.now());
    this.random = options.random ?? ((bytes) => randomBytes(bytes).toString("base64url"));
  }

  static fromEnv(env: NodeJS.ProcessEnv = process.env): GoogleAuth {
    let secret = "";
    try {
      secret = resolveSessionSecret(env);
    } catch {
      secret = "";
    }
    return new GoogleAuth({ config: googleConfig(env), secret });
  }

  get enabled(): boolean {
    return Boolean(this.config && this.secret);
  }

  start(input?: { invite?: string }): { url: string; state: string } {
    const config = this.config;
    if (!config || !this.secret) throw accountError("google_failed", "Google sign-in is not available");
    const invite = input?.invite?.trim() ?? "";
    const payload: StatePayload = {
      state: this.random(24),
      verifier: this.random(48),
      nonce: this.random(24),
      exp: this.now() + GOOGLE_STATE_TTL_MS,
      ...(INVITE_TOKEN.test(invite) ? { invite } : {}),
    };
    const challenge = createHash("sha256").update(payload.verifier).digest("base64url");
    const params = new URLSearchParams({
      client_id: config.clientId,
      redirect_uri: config.redirectUri,
      response_type: "code",
      scope: "openid email profile",
      state: payload.state,
      nonce: payload.nonce,
      code_challenge: challenge,
      code_challenge_method: "S256",
      prompt: "select_account",
    });
    return { url: `${AUTHORIZE_URL}?${params.toString()}`, state: signGoogleState(payload, this.secret) };
  }

  /** Checks the callback against the signed state, swaps the code, and reads the ID token claims. */
  async finish(input: { code: unknown; state: unknown; stateBlob: unknown }): Promise<GoogleIdentity & { invite?: string }> {
    const config = this.config;
    if (!config || !this.secret) failed();
    const saved = readGoogleState(input.stateBlob, this.secret, this.now());
    const state = typeof input.state === "string" ? input.state : "";
    if (!saved || !state || !fixedEqual(saved.state, state)) {
      throw accountError("google_state", "This sign-in attempt expired. Start again.");
    }
    const code = typeof input.code === "string" ? input.code.trim() : "";
    if (!code || code.length > 2_048) failed();
    let body: unknown = null;
    try {
      const response = await this.fetcher(TOKEN_URL, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          code,
          client_id: config.clientId,
          client_secret: config.clientSecret,
          redirect_uri: config.redirectUri,
          grant_type: "authorization_code",
          code_verifier: saved.verifier,
        }).toString(),
        signal: AbortSignal.timeout(EXCHANGE_TIMEOUT_MS),
      });
      if (response.ok) body = await response.json();
    } catch {
      body = null;
    }
    const idToken = body && typeof body === "object" ? (body as { id_token?: unknown }).id_token : undefined;
    const identity = this.readIdToken(idToken, saved.nonce, config.clientId);
    return saved.invite ? { ...identity, invite: saved.invite } : identity;
  }

  /**
   * The ID token came straight from Google's token endpoint over TLS with our
   * client secret, so OIDC allows trusting it without a JWKS check. The claims
   * are still checked.
   */
  private readIdToken(token: unknown, nonce: string, clientId: string): GoogleIdentity {
    if (typeof token !== "string") failed();
    const parts = token.split(".");
    if (parts.length !== 3 || !parts[1]) failed();
    let claims: Record<string, unknown>;
    try {
      claims = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8")) as Record<string, unknown>;
    } catch {
      failed();
    }
    const nowSec = Math.floor(this.now() / 1000);
    const audience = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
    if (!ISSUERS.has(String(claims.iss))) failed();
    if (!audience.includes(clientId)) failed();
    if (typeof claims.exp !== "number" || claims.exp + CLOCK_SKEW_SEC < nowSec) failed();
    if (typeof claims.iat === "number" && claims.iat - CLOCK_SKEW_SEC > nowSec) failed();
    if (typeof claims.nonce !== "string" || !fixedEqual(claims.nonce, nonce)) failed();
    const sub = typeof claims.sub === "string" ? claims.sub.trim() : "";
    const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
    if (!sub || sub.length > 255 || !email) failed();
    return { sub, email, emailVerified: claims.email_verified === true || claims.email_verified === "true" };
  }
}
