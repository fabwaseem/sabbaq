export function ipAllowed(list: string, ip: string | undefined): boolean {
  const entries = list.split(",").map((item) => item.trim()).filter(Boolean);
  if (entries.length === 0) return true;
  if (!ip?.trim()) return false;
  return entries.some((entry) => matches(entry, ip.trim()));
}

export function retentionCutoff(months: number, now: Date): Date {
  const copy = new Date(now);
  copy.setUTCMonth(copy.getUTCMonth() - months);
  return copy;
}

function matches(entry: string, ip: string): boolean {
  if (entry === ip) return true;
  const [base, bitsRaw] = entry.split("/");
  const bits = Number(bitsRaw);
  if (!base || !Number.isInteger(bits) || bits < 0 || bits > 32) return false;
  const left = ipv4(base);
  const right = ipv4(ip);
  if (left == null || right == null) return false;
  const mask = bits === 0 ? 0 : (~0 << (32 - bits)) >>> 0;
  return (left & mask) === (right & mask);
}

function ipv4(ip: string): number | null {
  const parts = ip.split(".");
  if (parts.length !== 4) return null;
  let value = 0;
  for (const part of parts) {
    const octet = Number(part);
    if (!Number.isInteger(octet) || octet < 0 || octet > 255) return null;
    value = (value << 8) + octet;
  }
  return value >>> 0;
}
