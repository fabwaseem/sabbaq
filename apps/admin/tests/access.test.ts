import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWTVerifyGetKey } from "jose";

type PrivateKey = Awaited<ReturnType<typeof generateKeyPair>>["privateKey"];
import { describe, expect, it } from "vitest";
import {
  AccessDenied,
  accessExemptPath,
  authenticateAccess,
  devBypassActive,
  normalizeTeamDomain,
} from "../src/lib/access";

const DOMAIN = "team.cloudflareaccess.com";
const AUD = "aud-tag";

async function keys() {
  const pair = await generateKeyPair("RS256", { extractable: true });
  const jwk = await exportJWK(pair.publicKey);
  jwk.kid = "test-key";
  jwk.alg = "RS256";
  jwk.use = "sig";
  return { privateKey: pair.privateKey, getKey: createLocalJWKSet({ keys: [jwk] }) };
}

function sign(
  privateKey: PrivateKey,
  overrides: { email?: string | null; issuer?: string; aud?: string; exp?: number | string } = {},
) {
  const claims: Record<string, unknown> = {};
  if (overrides.email !== null) claims.email = overrides.email ?? "waseem@example.com";
  return new SignJWT(claims)
    .setProtectedHeader({ alg: "RS256", kid: "test-key" })
    .setIssuer(overrides.issuer ?? `https://${DOMAIN}`)
    .setAudience(overrides.aud ?? AUD)
    .setIssuedAt()
    .setExpirationTime(overrides.exp ?? "2h")
    .sign(privateKey);
}

const production = { nodeEnv: "production", teamDomain: DOMAIN, aud: AUD };

describe("cloudflare access", () => {
  it("accepts a token signed by the team JWKS for the right audience", async () => {
    const { privateKey, getKey } = await keys();
    const token = await sign(privateKey);
    await expect(authenticateAccess({ token, env: production, getKey })).resolves.toEqual({
      email: "waseem@example.com",
    });
  });

  it("normalises the team domain and rejects a missing token, wrong aud, wrong issuer, expiry, and bad signature", async () => {
    expect(normalizeTeamDomain(`https://${DOMAIN.toUpperCase()}/`)).toBe(DOMAIN);
    const { privateKey, getKey } = await keys();
    const other = await generateKeyPair("RS256", { extractable: true });

    await expect(authenticateAccess({ token: "  ", env: production, getKey })).rejects.toMatchObject({
      reason: "missing",
    });
    await expect(
      authenticateAccess({ token: await sign(privateKey, { aud: "other" }), env: production, getKey }),
    ).rejects.toBeInstanceOf(AccessDenied);
    await expect(
      authenticateAccess({
        token: await sign(privateKey, { issuer: "https://evil.cloudflareaccess.com" }),
        env: production,
        getKey,
      }),
    ).rejects.toMatchObject({ reason: "invalid" });
    await expect(
      authenticateAccess({
        token: await sign(privateKey, { exp: Math.floor(Date.now() / 1000) - 120 }),
        env: production,
        getKey,
      }),
    ).rejects.toMatchObject({ reason: "invalid" });
    await expect(
      authenticateAccess({ token: await sign(other.privateKey), env: production, getKey }),
    ).rejects.toMatchObject({ reason: "invalid" });
    await expect(
      authenticateAccess({ token: await sign(privateKey, { email: null }), env: production, getKey }),
    ).rejects.toMatchObject({ reason: "invalid" });
    await expect(
      authenticateAccess({ token: await sign(privateKey), env: { nodeEnv: "production" }, getKey }),
    ).rejects.toMatchObject({ reason: "unconfigured" });
  });

  it("bypasses only when development and the explicit flag are both set", async () => {
    expect(devBypassActive({ nodeEnv: "development", devBypass: "1" })).toBe(true);
    expect(devBypassActive({ nodeEnv: "production", devBypass: "1" })).toBe(false);
    expect(devBypassActive({ nodeEnv: "development", devBypass: "0" })).toBe(false);

    const getKey: JWTVerifyGetKey = () => {
      throw new Error("jwks should not be used");
    };
    await expect(
      authenticateAccess({
        env: { nodeEnv: "development", devBypass: "1", devEmail: "dev@localhost" },
        getKey,
      }),
    ).resolves.toEqual({ email: "dev@localhost" });

    await expect(
      authenticateAccess({
        env: { nodeEnv: "production", devBypass: "1", devEmail: "dev@localhost", teamDomain: DOMAIN, aud: AUD },
        getKey,
      }),
    ).rejects.toMatchObject({ reason: "missing" });

    await expect(
      authenticateAccess({
        env: { nodeEnv: "development", teamDomain: DOMAIN, aud: AUD },
        getKey,
      }),
    ).rejects.toMatchObject({ reason: "missing" });
  });

  it("leaves only the empty health checks outside the jwt", () => {
    expect(accessExemptPath("/health")).toBe(true);
    expect(accessExemptPath("/api/health")).toBe(true);
    expect(accessExemptPath("/health/")).toBe(false);
    expect(accessExemptPath("/api/health/")).toBe(false);
    expect(accessExemptPath("/")).toBe(false);
    expect(accessExemptPath("/healthz")).toBe(false);
  });
});
