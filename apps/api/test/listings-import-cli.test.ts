import { describe, expect, it } from "vitest";
import { parseImportArgs } from "../src/modules/listings/listings-import-cli";

describe("listings import cli", () => {
  it("reads the workspace, file, apply flag, and strategy", () => {
    expect(parseImportArgs(["--workspace", "demo", "--file", "listings.csv"])).toEqual({
      workspace: "demo",
      file: "listings.csv",
      apply: false,
      strategy: "replace",
    });
    expect(parseImportArgs(["--file", "a.csv", "--workspace", "north", "--apply", "--strategy", "upsert"]).strategy).toBe(
      "upsert",
    );
  });

  it("refuses to run without a workspace and a file", () => {
    expect(() => parseImportArgs(["--apply"])).toThrow(/--workspace/);
  });
});
