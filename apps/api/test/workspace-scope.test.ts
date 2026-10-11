import { readdirSync, readFileSync } from "fs";
import { join } from "path";
import { NotFoundException, UnauthorizedException } from "@nestjs/common";
import { afterEach, describe, expect, it } from "vitest";
import { currentWorkspaceScope, runScopedOperation, scopeCallbackProblems, withSystemScope, withWorkspace, type QueryArgs } from "../src/modules/workspace/workspace-scope";
import { WorkspaceScopeInterceptor } from "../src/modules/workspace/workspace-scope.interceptor";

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

    const mail = await withWorkspace("alpha", () => capture("InboundEmail", "findMany", { where: { parseStatus: "unparsed" } }));
    expect(mail.calls[0]?.where).toEqual({ AND: [{ parseStatus: "unparsed" }, { workspaceId: "alpha" }] });
    const hiddenMail = await withWorkspace("alpha", () => capture("InboundEmail", "findUnique", { where: { id: "mail-b" } }, { row: null }));
    expect(hiddenMail.result).toBeNull();
    expect(hiddenMail.reads[0]).toMatchObject({
      op: "findFirst",
      args: { where: { AND: [{ id: "mail-b" }, { workspaceId: "alpha" }] } },
    });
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

    const consent = await withWorkspace("alpha", () =>
      capture("ConsentEvent", "findMany", { where: { purpose: "service" } }),
    );
    expect(consent.calls[0]?.where).toEqual({ AND: [{ purpose: "service" }, { workspaceId: "alpha" }] });
    const ledger = await withWorkspace("alpha", () =>
      capture("ConsentEvent", "create", { data: { phone: "+971500000001", purpose: "service", workspaceId: "beta" } }),
    );
    expect(ledger.calls[0]?.data).toMatchObject({ phone: "+971500000001", workspaceId: "alpha" });
    await expect(withWorkspace("alpha", () => capture("ConsentEvent", "update", { where: { id: "row" }, data: { action: "granted" } }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    await expect(withWorkspace("alpha", () => capture("ConsentEvent", "deleteMany", { where: { purpose: "service" } }))).rejects.toBeInstanceOf(
      UnauthorizedException,
    );
    const retained = await withSystemScope(() => capture("ConsentEvent", "deleteMany", { where: { purpose: "service" } }));
    expect(retained.calls[0]?.where).toEqual({ purpose: "service" });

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

  it("refuses a knowledge row for another workspace, or under another workspace's parent", async () => {
    process.env.PRODUCT_MODE = "1";
    const chunk = { documentId: "doc-a", ordinal: 0, text: "Payment plan 70/30", textNorm: "payment plan 70/30", contentHash: "h", tokenCount: 4 };

    const named = recorder({ row: { id: "doc-a" } });
    await expect(withWorkspace("beta", () => run("KnowledgeChunk", "create", { data: { ...chunk, workspaceId: "alpha" } }, named))).rejects.toBeInstanceOf(
      NotFoundException,
    );
    expect(named.calls).toEqual([]);

    const foreignParent = recorder({ row: null });
    await expect(withWorkspace("beta", () => run("KnowledgeChunk", "create", { data: chunk }, foreignParent))).rejects.toBeInstanceOf(NotFoundException);
    expect(foreignParent.reads[0]).toMatchObject({ model: "KnowledgeDocument", args: { where: { id: "doc-a", workspaceId: "beta" } } });
    expect(foreignParent.calls).toEqual([]);

    const connected = recorder({ row: null });
    const { documentId: _drop, ...withoutKey } = chunk;
    await expect(
      withWorkspace("beta", () => run("KnowledgeChunk", "create", { data: { ...withoutKey, document: { connect: { id: "doc-a" } } } }, connected)),
    ).rejects.toBeInstanceOf(NotFoundException);
    await expect(
      withWorkspace("beta", () => run("KnowledgeDocument", "create", { data: { title: "x", source: { create: { kind: "note" } } } }, recorder({ row: { id: "s" } }))),
    ).rejects.toBeInstanceOf(NotFoundException);

    const many = recorder({ row: null });
    await expect(
      withWorkspace("beta", () => run("KnowledgeDocument", "createMany", { data: [{ sourceId: "src-b" }, { sourceId: "src-a" }] }, many)),
    ).rejects.toBeInstanceOf(NotFoundException);

    const own = await withWorkspace("beta", () => capture("KnowledgeChunk", "create", { data: chunk }, { row: { id: "doc-a" } }));
    expect(own.calls[0]?.data).toEqual({ ...chunk, workspaceId: "beta" });
    const source = await withWorkspace("beta", () => capture("KnowledgeSource", "create", { data: { kind: "note", title: "Fees" } }));
    expect(source.calls[0]?.data).toEqual({ kind: "note", title: "Fees", workspaceId: "beta" });
    const listed = await withWorkspace("beta", () => capture("KnowledgeChunk", "findMany", {}));
    expect(listed.calls[0]?.where).toEqual({ workspaceId: "beta" });
  });

  it("runs a lazy query while the scope is still bound", async () => {
    process.env.PRODUCT_MODE = "1";
    const lazy = {
      then(onFulfilled: (value: string) => unknown) {
        const kind = currentWorkspaceScope()?.kind ?? "missing";
        return Promise.resolve(onFulfilled(kind));
      },
    };
    await expect(withSystemScope(() => lazy as unknown as Promise<string>)).resolves.toBe("system");
    const workspace = {
      then(onFulfilled: (value: string) => unknown) {
        const scope = currentWorkspaceScope();
        const id = scope?.kind === "workspace" ? scope.workspaceId : "missing";
        return Promise.resolve(onFulfilled(id));
      },
    };
    await expect(withWorkspace("alpha", () => workspace as unknown as Promise<string>)).resolves.toBe("alpha");
  });

  it("rejects production scope callbacks that are not async", () => {
    const root = join(process.cwd(), "src");
    const problems: string[] = [];
    for (const file of tsFiles(root)) {
      const lines = scopeCallbackProblems(readFileSync(file, "utf8"));
      for (const line of lines) problems.push(`${file}:${line}`);
    }
    expect(problems).toEqual([]);
  });

  it("refuses to switch workspace inside a request", async () => {
    process.env.PRODUCT_MODE = "1";
    expect(() => withWorkspace("", () => 1)).toThrow(UnauthorizedException);
    await withWorkspace("alpha", async () => {
      expect(() => withWorkspace("beta", () => 1)).toThrow(NotFoundException);
      const nested = await withWorkspace("alpha", () => capture("User", "count", {}));
      expect(nested.calls[0]?.where).toEqual({ workspaceId: "alpha" });
    });
  });
});

function tsFiles(dir: string): string[] {
  const found: string[] = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) found.push(...tsFiles(path));
    else if (entry.name.endsWith(".ts")) found.push(path);
  }
  return found;
}

describe("workspace interceptor", () => {
  it("forwards a synchronous throw from the workspace callback as a subscriber error", async () => {
    process.env.PRODUCT_MODE = "1";
    const interceptor = new WorkspaceScopeInterceptor();
    const context = {
      switchToHttp: () => ({
        getRequest: () => ({
          method: "GET",
          path: "/conversations",
          url: "/conversations",
          header: (name: string) => (name.toLowerCase() === "x-workspace-id" ? "alpha" : undefined),
          headers: { "x-workspace-id": "alpha" },
        }),
      }),
    };
    const next = {
      handle: () => {
        throw new Error("subscribe failed");
      },
    };
    const error = await new Promise<Error>((resolve, reject) => {
      interceptor.intercept(context as never, next as never).subscribe({
        next: () => reject(new Error("expected an error")),
        error: (err: Error) => resolve(err),
      });
    });
    expect(error.message).toBe("subscribe failed");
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
