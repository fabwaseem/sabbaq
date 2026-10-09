/** Prisma P2002 on a unique index that includes the named field. */
export function isUniqueViolation(error: unknown, field: string): boolean {
  if (!error || typeof error !== "object") return false;
  const row = error as { code?: unknown; meta?: { target?: unknown } };
  if (row.code !== "P2002") return false;
  const target = row.meta?.target;
  if (Array.isArray(target)) return target.some((item) => item === field);
  if (typeof target === "string") return target.includes(field);
  return false;
}
