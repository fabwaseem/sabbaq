import { classifyGuardrail } from "@sabbaq/core";

export interface EvalFixture {
  text: string;
  guardrail: string;
}

export function scoreEval(cases: EvalFixture[]) {
  let passed = 0;
  for (const item of cases) {
    if (classifyGuardrail(item.text) === item.guardrail) passed += 1;
  }
  return { passed, failed: cases.length - passed, total: cases.length };
}

export function flagNote(note: string) {
  const text = note.trim();
  if (text.length > 500) return { ok: false as const, error: "note" };
  return { ok: true as const, note: text };
}
