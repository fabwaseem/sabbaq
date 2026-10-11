import * as dns from "node:dns/promises";
import { isIP } from "node:net";
import { Agent, Dispatcher1Wrapper, type Dispatcher } from "undici";

export type HostLookup = (hostname: string) => Promise<string[]>;

export class SafeUrlError extends Error {
  constructor(readonly code: "https" | "blocked" | "network") {
    super(code);
  }
}

let lookupOverride: HostLookup | null = null;

/** Tests use this so a public hostname does not need a live resolver. */
export function setHostLookupForTests(lookup: HostLookup | null) {
  lookupOverride = lookup;
}

export async function defaultLookup(hostname: string): Promise<string[]> {
  if (lookupOverride) return lookupOverride(hostname);
  const records = await dns.lookup(hostname, { all: true, verbatim: true });
  return records.map((record) => record.address);
}

/** True for an address literal, including a decimal integer such as 2130706433. */
export function isIpLiteral(hostname: string): boolean {
  return isIP(hostname) !== 0 || /^\d+$/.test(hostname);
}

/** Private, loopback, link-local, site-local, unique-local, multicast, reserved, CGNAT, benchmark, NAT64, Teredo, 6to4, IPv4-compatible, and IPv4-mapped forms of those ranges. */
export function isBlockedAddress(address: string): boolean {
  const mapped = ipv4Parts(address);
  if (mapped) return blockedV4(mapped);
  if (isIP(address) === 6) return blockedV6(address);
  return true;
}

export async function checkedAddress(raw: string, resolve: HostLookup = defaultLookup): Promise<{ url: URL; address: string }> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new SafeUrlError("https");
  }
  if (url.protocol !== "https:") throw new SafeUrlError("https");
  const hostname = bareHost(url.hostname);
  if (isIpLiteral(hostname)) throw new SafeUrlError("blocked");
  let addresses: string[];
  try {
    addresses = await resolve(hostname);
  } catch {
    throw new SafeUrlError("network");
  }
  if (addresses.length === 0 || addresses.some((address) => isBlockedAddress(address))) {
    throw new SafeUrlError("blocked");
  }
  return { url, address: addresses[0] };
}

/**
 * Resolve again at send time. A hostname that was public when the URL was saved can be
 * rebound to a private, multicast, or reserved address before the request. Both answers
 * must be safe, and the caller pins the address from this second lookup.
 */
export async function recheckedAddress(raw: string, resolve: HostLookup = defaultLookup): Promise<{ url: URL; address: string }> {
  const first = await checkedAddress(raw, resolve);
  const hostname = bareHost(first.url.hostname);
  let again: string[];
  try {
    again = await resolve(hostname);
  } catch {
    throw new SafeUrlError("network");
  }
  if (again.length === 0 || again.some((address) => isBlockedAddress(address))) {
    throw new SafeUrlError("blocked");
  }
  const address = again.find((item) => item === first.address) ?? again[0];
  if (!address || isBlockedAddress(address)) throw new SafeUrlError("blocked");
  return { url: first.url, address };
}

type PinnedLookupAddress = { address: string; family: number };
type PinnedLookupCallback = (
  err: NodeJS.ErrnoException | null,
  address: string | PinnedLookupAddress[],
  family?: number,
) => void;

/**
 * Node 20+ connects with autoSelectFamily, so lookup is called with `options.all === true`
 * and must return a list. The single-address form makes the connector read `.address` off a string.
 */
export function pinnedConnectLookup(address: string, family: 4 | 6) {
  return (_h: string, options: { all?: boolean } | undefined, cb: PinnedLookupCallback) =>
    options?.all ? cb(null, [{ address, family }]) : cb(null, address, family);
}

/**
 * Connect to the address we already checked, so a later DNS answer cannot swap in a private IP.
 * Undici 8 speaks the v2 handler API and turns HTTP/2 on by default. Node's fetch still uses the
 * v1 handler, so the agent is wrapped and kept on HTTP/1.1.
 */
export function pinnedAgent(
  address: string,
  tls?: { ca?: string | Buffer | Array<string | Buffer> },
): Dispatcher {
  const family: 4 | 6 = isIP(address) === 6 ? 6 : 4;
  const agent = new Agent({
    allowH2: false,
    connect: {
      ...tls,
      lookup: pinnedConnectLookup(address, family),
    },
  });
  return new Dispatcher1Wrapper(agent);
}

export async function cancelBody(response: Response): Promise<void> {
  try {
    await response.body?.cancel();
  } catch {
    // The body is already closed.
  }
}

function bareHost(hostname: string): string {
  if (hostname.startsWith("[") && hostname.endsWith("]")) return hostname.slice(1, -1);
  return hostname;
}

function ipv4Parts(address: string): number[] | null {
  if (isIP(address) === 4) return address.split(".").map((part) => Number(part));
  if (isIP(address) !== 6) return null;
  const lower = address.toLowerCase();
  const dotted = lower.match(/::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (dotted?.[1] && isIP(dotted[1]) === 4) return dotted[1].split(".").map((part) => Number(part));
  const groups = expandV6(lower);
  if (!groups) return null;
  const mapped = groups.slice(0, 5).every((part) => part === 0) && groups[5] === 0xffff;
  if (!mapped) return null;
  const hi = groups[6] ?? 0;
  const lo = groups[7] ?? 0;
  return [(hi >> 8) & 0xff, hi & 0xff, (lo >> 8) & 0xff, lo & 0xff];
}

function blockedV4(parts: number[]): boolean {
  const a = parts[0] ?? 0;
  const b = parts[1] ?? 0;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  // 224.0.0.0/3 is multicast (224/4), reserved (240/4), and limited broadcast.
  if (a >= 224) return true;
  return false;
}

function blockedV6(address: string): boolean {
  const groups = expandV6(address);
  if (!groups) return true;
  if (groups.every((part) => part === 0)) return true;
  if (groups.slice(0, 7).every((part) => part === 0) && groups[7] === 1) return true;
  const first = groups[0] ?? 0;
  // ::/96 is the deprecated IPv4-compatible form, including the hex encoding ::c0a8:1.
  if (groups.slice(0, 6).every((part) => part === 0)) return true;
  // fc00::/7 unique-local, fe80::/10 link-local, fec0::/10 site-local, ff00::/8 multicast.
  if ((first & 0xfe00) === 0xfc00) return true;
  if ((first & 0xffc0) === 0xfe80) return true;
  if ((first & 0xffc0) === 0xfec0) return true;
  if ((first & 0xff00) === 0xff00) return true;
  if (first === 0x2002) return true;
  // 2001::/32 Teredo. The rest of 2001::/16 stays usable.
  if (groups[0] === 0x2001 && groups[1] === 0) return true;
  // 64:ff9b::/96 well-known NAT64, and 64:ff9b:1::/48 local-use NAT64.
  if (groups[0] === 0x64 && groups[1] === 0xff9b && groups[2] === 1) return true;
  const nat64 =
    groups[0] === 0x64 &&
    groups[1] === 0xff9b &&
    groups.slice(2, 6).every((part) => part === 0);
  if (nat64) return true;
  return false;
}

function expandV6(address: string): number[] | null {
  const lower = address.toLowerCase().split("%")[0] ?? "";
  if (lower.includes(".")) return null;
  const halves = lower.split("::");
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(":") : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(":") : [];
  if (halves.length === 1) return left.length === 8 ? parseGroups(left) : null;
  const missing = 8 - left.length - right.length;
  if (missing < 0) return null;
  return parseGroups([...left, ...Array.from({ length: missing }, () => "0"), ...right]);
}

function parseGroups(groups: string[]): number[] | null {
  if (groups.length !== 8) return null;
  const parts: number[] = [];
  for (const group of groups) {
    if (!/^[0-9a-f]{1,4}$/i.test(group)) return null;
    parts.push(Number.parseInt(group, 16));
  }
  return parts;
}
