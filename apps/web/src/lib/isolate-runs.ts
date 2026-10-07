/** Short LTR runs stay on one line. Longer ones may wrap so a bubble cannot overflow. */
export const ISOLATE_NOWRAP_MAX = 28;

export type IsolatePiece =
  | { kind: "text"; text: string }
  | { kind: "isolate"; text: string; nowrap: boolean };

/** Split stored text on FSI…PDI. The message itself is not rewritten. */
export function splitIsolates(value: string): IsolatePiece[] {
  const pieces: IsolatePiece[] = [];
  const pattern = /\u2068([^\u2069]*)\u2069/g;
  let last = 0;
  for (const match of value.matchAll(pattern)) {
    const start = match.index ?? 0;
    if (start > last) pieces.push({ kind: "text", text: value.slice(last, start) });
    const text = match[1];
    pieces.push({ kind: "isolate", text, nowrap: text.length <= ISOLATE_NOWRAP_MAX });
    last = start + match[0].length;
  }
  if (last < value.length) pieces.push({ kind: "text", text: value.slice(last) });
  if (pieces.length === 0) pieces.push({ kind: "text", text: value });
  return pieces;
}
