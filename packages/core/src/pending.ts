export interface OptimisticLike {
  body: string;
  direction: string;
  audience: string;
}

/** Drop local bubbles once the same lead message has arrived from the server. */
export function reconcileOptimistic<T extends OptimisticLike>(
  pending: T[],
  server: OptimisticLike[],
): T[] {
  const used = new Set<number>();
  return pending.filter((item) => {
    const index = server.findIndex(
      (message, i) =>
        !used.has(i) &&
        message.audience === item.audience &&
        message.direction === item.direction &&
        message.body === item.body,
    );
    if (index < 0) return true;
    used.add(index);
    return false;
  });
}
