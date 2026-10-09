import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { PrismaClient } from "@prisma/client";
import { runScopedOperation, type QueryArgs } from "./workspace-scope";

const DELEGATES = [
  "settings",
  "workspace",
  "whatsAppTemplate",
  "user",
  "authToken",
  "whatsAppConnection",
  "agent",
  "listing",
  "conversation",
  "message",
  "costEvent",
  "demoRequest",
  "webhookEvent",
] as const;

const DELEGATE_BY_MODEL: Record<string, (typeof DELEGATES)[number]> = {
  Settings: "settings",
  Workspace: "workspace",
  WhatsAppTemplate: "whatsAppTemplate",
  User: "user",
  AuthToken: "authToken",
  WhatsAppConnection: "whatsAppConnection",
  Agent: "agent",
  Listing: "listing",
  Conversation: "conversation",
  Message: "message",
  CostEvent: "costEvent",
  DemoRequest: "demoRequest",
  WebhookEvent: "webhookEvent",
};

type ModelDelegate = {
  findFirst?: (args: QueryArgs) => Promise<unknown>;
  findUnique?: (args: QueryArgs) => Promise<unknown>;
};

function extensionFor(originals: Record<string, ModelDelegate>) {
  return {
    name: "workspaceScope",
    query: {
      $allModels: {
        async $allOperations({
          model,
          operation,
          args,
          query,
        }: {
          model: string;
          operation: string;
          args: QueryArgs;
          query: (args: QueryArgs) => Promise<unknown>;
        }) {
          return runScopedOperation({
            model,
            operation,
            args,
            query,
            read: (target, op, readArgs) => {
              const delegate = originals[DELEGATE_BY_MODEL[target] ?? ""];
              const fn = delegate?.[op];
              if (!fn) return Promise.reject(new Error("Workspace scope could not read " + target));
              return fn(readArgs);
            },
          });
        },
      },
    },
  };
}

function scopedClient(base: PrismaClient): PrismaClient {
  const originals: Record<string, ModelDelegate> = {};
  const raw = base as unknown as Record<string, ModelDelegate>;
  for (const name of DELEGATES) originals[name] = raw[name];
  return base.$extends(extensionFor(originals)) as unknown as PrismaClient;
}

/** Used by the listings CLI, which does not boot Nest. */
export function createScopedPrisma(): PrismaClient {
  return scopedClient(new PrismaClient());
}

@Injectable()
export class PrismaService extends PrismaClient implements OnModuleInit, OnModuleDestroy {
  constructor() {
    super();
    const extended = scopedClient(this);
    const models = extended as unknown as Record<string, unknown>;
    for (const name of DELEGATES) {
      Object.defineProperty(this, name, {
        configurable: true,
        enumerable: true,
        get() {
          return models[name];
        },
      });
    }
    Object.defineProperty(this, "$transaction", {
      configurable: true,
      value: extended.$transaction.bind(extended),
    });
  }

  async onModuleInit() {
    await this.$connect();
  }

  async onModuleDestroy() {
    await this.$disconnect();
  }
}
