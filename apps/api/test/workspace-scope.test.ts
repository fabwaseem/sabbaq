import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { runScopedOperation, withSystemScope, withWorkspace, type QueryArgs } from "../src/workspace-scope";

const previousMode = process.env.PRODUCT_MODE;

afterEach(() => {
  if (previousMode === undefined) delete process.env.PRODUCT_MODE;
  else process.env.PRODUCT_MODE = previousMode;
});

describe("workspace scope", () => {
  it("leaves demo queries unchanged when no scope is set", async () => {
    delete process.env.PRODUCT_MODE;
    const seen = await capture("Agent", "findMany", { where: { active: true } });
    expect(seen.calls).toEqual([{ where: { active: true } }]);
    expect(seen.reads).toEqual([]);
  });

  it("fails closed when product mode has no workspace scope", async () => {
    process.env.PRODUCT_MODE = "1";
    const seen = recorder();
    await expect(run("Conversation", "findMany", {}, seen)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(seen.calls).toEqual([]);
    await expect(run("Settings", "findUnique", { where: { id: 1 } }, seen)).rejects.toBeInstanceOf(UnauthorizedException);
    expect(seen.calls).toEqual([]);
  });

  it("lets system scope through and still rejects the legacy settings table", async () => {
    process.env.PRODUCT_MODE = "1";
    const seen = await withSystemScope(() => capture("Listing", "findMany", { where: { active: true } }));
    expect(seen.calls).toEqual([{ where: { active: true } }]);
    await expect(withSystemScope(() => run("Settings", "update", { where: { id: 1 }, data: { brokerageName: "x" } }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const demoRequest = await withSystemScope(() => capture("DemoRequest", "findMany", {}));
    expect(demoRequest.calls).toEqual([{}]);
  });

  it("injects the signed workspace and refuses another workspace's row", async () => {
    process.env.PRODUCT_MODE = "1";
    const listed = await withWorkspace("alpha", () => capture("Agent", "findMany", { where: { active: true } }));
    expect(listed.calls[0]?.where).toEqual({ AND: [{ active: true }, { workspaceId: "alpha" }] });

    const missed = await withWorkspace("alpha", () => capture("Agent", "findUnique", { where: { id: "agent-b" } }, { row: null }));
    expect(missed.result).toBeNull();
    expect(missed.calls).toEqual([]);
    expect(missed.reads[0]).toMatchObject({
      op: "findFirst",
      args: { where: { AND: [{ id: "agent-b" }, { workspaceId: "alpha" }] } },
    });

    await expect(
      withWorkspace("alpha", () => run("Agent", "update", { where: { id: "agent-b" }, data: { name: "Stolen" } }, recorder({ row: null }))),
    ).rejects.toBeInstanceOf(NotFoundException);

    const own = await withWorkspace("alpha", () =>
      capture("Agent", "update", { where: { id: "agent-a" }, data: { name: "Ada", workspaceId: "beta" } }, { row: { id: "agent-a" } }),
    );
    expect(own.calls[0]).toMatchObject({ where: { id: "agent-a" }, data: { name: "Ada" } });

    const created = await withWorkspace("alpha", () =>
      capture("Agent", "create", { data: { name: "Ada", workspaceId: "demo" } }),
    );
    expect(created.calls[0]?.data).toEqual({ name: "Ada", workspaceId: "alpha" });

    const compound = await withWorkspace("alpha", () =>
      capture("WhatsAppTemplate", "findUnique", {
        where: { workspaceId_name_language: { workspaceId: "beta", name: "hello", language: "en" } },
      }),
    );
    expect(compound.result).toBeNull();
    expect(compound.calls).toEqual([]);
  });

  it("scopes messages through their conversation and workspaces by id", async () => {
    process.env.PRODUCT_MODE = "1";
    const messages = await withWorkspace("alpha", () => capture("Message", "findMany", { where: { direction: "in" } }));
    expect(messages.calls[0]?.where).toEqual({
      AND: [{ direction: "in" }, { conversation: { workspaceId: "alpha" } }],
    });

    const workspaces = await withWorkspace("alpha", () => capture("Workspace", "findMany", {}));
    expect(workspaces.calls[0]?.where).toEqual({ id: "alpha" });

    const other = await withWorkspace("alpha", () => capture("Workspace", "findUnique", { where: { id: "beta" } }));
    expect(other.result).toBeNull();
    expect(other.calls).toEqual([]);
  });

  it("refuses to switch workspace inside a request", async () => {
    process.env.PRODUCT_MODE = "1";
    await expect(withWorkspace("", () => 1)).rejects.toBeInstanceOf(UnauthorizedException);
    await withWorkspace("alpha", async () => {
      await expect(withWorkspace("beta", () => 1)).rejects.toBeInstanceOf(NotFoundException);
      const nested = await withWorkspace("alpha", () => capture("User", "count", {}));
      expect(nested.calls[0]?.where).toEqual({ workspaceId: "alpha" });
    });
  });
});

function recorder(options?: { row?: unknown }) {
  const calls: QueryArgs[] = [];
  const reads: Array<{ model: string; op: string; args: QueryArgs }> = [];
  return {
    calls,
    reads,
    query: async (args: QueryArgs) => {
      calls.push(args);
      return { ok: true };
    },
    read: async (model: string, op: "findFirst" | "findUnique", args: QueryArgs) => {
      reads.push({ model, op, args });
      return options?.row ?? null;
    },
  };
}

function run(model: string, operation: string, args: QueryArgs, seen = recorder()) {
  return runScopedOperation({ model, operation, args, query: seen.query, read: seen.read });
}

async function capture(model: string, operation: string, args: QueryArgs, options?: { row?: unknown }) {
  const seen = recorder(options);
  const result = await run(model, operation, args, seen);
  return { ...seen, result };
}
