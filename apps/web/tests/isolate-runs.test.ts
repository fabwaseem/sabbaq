import assert from "node:assert/strict";
import { test } from "node:test";
import { ISOLATE_NOWRAP_MAX, splitIsolates } from "../src/lib/isolate-runs.ts";

const FSI = "\u2068";
const PDI = "\u2069";

test("keeps a listing ref whole and lets a very long run wrap", () => {
  const line = `• دبي مارينا · ${FSI}Marina Crest Residences${PDI} · ${FSI}JVC-S-1-02${PDI}`;
  const pieces = splitIsolates(line);
  const building = pieces.find((piece) => piece.kind === "isolate" && piece.text === "Marina Crest Residences");
  const ref = pieces.find((piece) => piece.kind === "isolate" && piece.text === "JVC-S-1-02");
  assert.equal(building?.kind === "isolate" && building.nowrap, true);
  assert.equal(ref?.kind === "isolate" && ref.nowrap, true);
  const long = "A".repeat(ISOLATE_NOWRAP_MAX + 1);
  const wrapped = splitIsolates(`${FSI}${long}${PDI}`);
  assert.deepEqual(wrapped, [{ kind: "isolate", text: long, nowrap: false }]);
});
