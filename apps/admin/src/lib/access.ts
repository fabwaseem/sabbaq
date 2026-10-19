import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { env } from "./env";

export class AccessDenied extends Error {
  constructor(readonly reason: "missing" | "invalid" | "unconfigured") {
    super(reason);
    this.name = "AccessDenied";
  }
}

export interface AccessEnv {
  nodeEnv?: string;
  devBypass?: string;
  devEmail?: string;
  teamDomain?: string;
  aud?: string;
}

const jwksCache = new Map<string, JWTVerifyGetKey>();

export function accessEnv(): AccessEnv {
  return {
    nodeEnv: env("NODE_ENV"),
    devBypass: env("CF_ACCESS_DEV_BYPASS"),
    devEmail: env("CF_ACCESS_DEV_EMAIL"),
    teamDomain: env("CF_ACCESS_TEAM_DOMAIN"),
    aud: env("CF_ACCESS_AUD"),
  };
}

/** Local bypass is explicit and ignored outside development. */
export function devBypassActive(input: AccessEnv): boolean {
  return input.nodeEnv === "development" && input.devBypass === "1";
}

/** Coolify can probe these paths on the container. They return no data. */
export function accessExemptPath(pathname: string): boolean {
  return pathname === "/health" || pathname === "/api/health";
}

export function normalizeTeamDomain(raw: string): string {
  let value = raw.trim().toLowerCase();
  value = value.replace(/^https?:\/\//, "");
  value = value.split("/")[0]?.split("?")[0] ?? "";
  if (!/^[a-z0-9.-]+$/.test(value) || value.includes("..") || value.startsWith(".") || value.endsWith(".") || !value.includes(".")) {
    throw new AccessDenied("unconfigured");
  }
  return value;
}

export function remoteJwks(teamDomain: string): JWTVerifyGetKey {
  const domain = normalizeTeamDomain(teamDomain);
  const cached = jwksCache.get(domain);
  if (cached) return cached;
  const set = createRemoteJWKSet(new URL(`https://${domain}/cdn-cgi/access/certs`));
  jwksCache.set(domain, set);
  return set;
}

function isMailbox(value: string): boolean {
  return value.length <= 200 && /^[^\s@]+@[^\s@]+$/.test(value);
}

export async function authenticateAccess(input: {
  token?: string | null;
  env: AccessEnv;
  getKey?: JWTVerifyGetKey;
}): Promise<{ email: string }> {
  if (devBypassActive(input.env)) {
    const email = input.env.devEmail?.trim() || "dev@localhost";
    if (!isMailbox(email)) throw new AccessDenied("unconfigured");
    return { email };
  }

  const domainRaw = input.env.teamDomain?.trim() ?? "";
  const aud = input.env.aud?.trim() ?? "";
  if (!domainRaw || !aud) throw new AccessDenied("unconfigured");

  const domain = normalizeTeamDomain(domainRaw);
  const token = input.token?.trim() ?? "";
  if (!token) throw new AccessDenied("missing");

  try {
    const { payload } = await jwtVerify(token, input.getKey ?? remoteJwks(domain), {
      issuer: `https://${domain}`,
      audience: aud,
      algorithms: ["RS256"],
      clockTolerance: 30,
    });
    const email = typeof payload.email === "string" ? payload.email.trim() : "";
    if (!isMailbox(email)) throw new AccessDenied("invalid");
    return { email };
  } catch (err) {
    if (err instanceof AccessDenied) throw err;
    throw new AccessDenied("invalid");
  }
}
