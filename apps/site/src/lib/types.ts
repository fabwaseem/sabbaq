export type Dict = Record<string, unknown>;

export function asDict(value: unknown): Dict {
  return value as Dict;
}

export function text(value: unknown): string {
  return String(value ?? "");
}
