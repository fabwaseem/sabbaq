import { describe, expect, it } from "vitest";
import { isPaletteShortcut } from "../src/lib/palette";

describe("command palette shortcut", () => {
  it("opens from meta-k and from ctrl-k", () => {
    expect(isPaletteShortcut({ key: "k", metaKey: true, ctrlKey: false, altKey: false })).toBe(true);
    expect(isPaletteShortcut({ key: "K", metaKey: false, ctrlKey: true, altKey: false })).toBe(true);
    expect(isPaletteShortcut({ key: "k", metaKey: true, ctrlKey: true, altKey: false })).toBe(true);
    expect(isPaletteShortcut({ key: "k", metaKey: false, ctrlKey: false, altKey: false })).toBe(false);
    expect(isPaletteShortcut({ key: "k", metaKey: true, ctrlKey: false, altKey: true })).toBe(false);
    expect(isPaletteShortcut({ key: "p", metaKey: true, ctrlKey: false, altKey: false })).toBe(false);
  });
});
