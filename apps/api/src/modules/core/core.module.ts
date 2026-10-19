import { Global, Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { RATE_LIMIT_STORE, PostgresRateWindowStore } from "../common/rate-limit";
import { SIGNUP_ABUSE, SignupAbuse } from "../auth/signup-abuse";
import { GOOGLE_AUTH, GoogleAuth } from "../auth/google-auth";
import { AdminSessionGuard } from "../admin/admin-perm";
import { AdminUsers } from "../admin/admin-users";
import { AuditLog } from "../common/audit";
import { AuthService } from "../auth/auth.service";
import { DeskGuard } from "../desk/desk.guard";
import { DeskService } from "../desk/desk.service";
import { ProductAuthGuard } from "../auth/product-auth.guard";
import { GeminiService } from "../llm/gemini";
import { LlmService } from "../llm/llm";
import { OpenAIService } from "../llm/openai";
import { CryptoService } from "../crypto/crypto.service";
import { KnowledgeIngest } from "../knowledge/knowledge-ingest";
import { KnowledgeSearch } from "../knowledge/knowledge-search";
import { objectStoreFromEnv } from "../common/object-store";
import { OnboardingService } from "../onboarding/onboarding";
import { ProbeController } from "../common/probe.controller";
import { PrismaService } from "../common/prisma.service";
import { ShutdownCoordinator } from "../common/shutdown";
import { WhatsAppService } from "../whatsapp/whatsapp";
import { PrismaWebhookStore, WebhookInbox } from "../whatsapp/webhook-inbox";
import { InboundEmailService } from "../mail/inbound-email";
import { WebhookJobs } from "../whatsapp/webhook-jobs";
import { AdminSystemScopeInterceptor } from "../admin/admin-system-scope.interceptor";
import { WorkspaceScopeInterceptor } from "../workspace/workspace-scope.interceptor";

@Global()
@Module({
  controllers: [ProbeController],
  providers: [
    PrismaService,
    AuditLog,
    CryptoService,
    WhatsAppService,
    OnboardingService,
    GeminiService,
    OpenAIService,
    LlmService,
    {
      provide: KnowledgeIngest,
      useFactory: (prisma: PrismaService, openai: OpenAIService) =>
        new KnowledgeIngest(prisma, openai, undefined, undefined, { store: objectStoreFromEnv(), scanned: openai.configured ? openai : null }),
      inject: [PrismaService, OpenAIService],
    },
    {
      provide: KnowledgeSearch,
      useFactory: (prisma: PrismaService, openai: OpenAIService) => new KnowledgeSearch(prisma, openai.configured ? openai : null),
      inject: [PrismaService, OpenAIService],
    },
    DeskService,
    AuthService,
    AdminUsers,
    AdminSessionGuard,
    {
      provide: WebhookInbox,
      useFactory: (prisma: PrismaService, desk: DeskService) => new WebhookInbox(new PrismaWebhookStore(prisma), desk),
      inject: [PrismaService, DeskService],
    },
    InboundEmailService,
    WebhookJobs,
    ShutdownCoordinator,
    { provide: APP_GUARD, useClass: DeskGuard },
    { provide: APP_GUARD, useClass: ProductAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: WorkspaceScopeInterceptor },
    { provide: APP_INTERCEPTOR, useClass: AdminSystemScopeInterceptor },
    {
      provide: RATE_LIMIT_STORE,
      useFactory: (prisma: PrismaService) =>
        new PostgresRateWindowStore({
          $queryRaw: (query, ...values) => prisma.$queryRaw(query, ...values),
          $executeRaw: (query, ...values) => prisma.$executeRaw(query, ...values),
        }),
      inject: [PrismaService],
    },
    { provide: SIGNUP_ABUSE, useFactory: () => SignupAbuse.fromEnv() },
    { provide: GOOGLE_AUTH, useFactory: () => GoogleAuth.fromEnv() },
  ],
  exports: [
    PrismaService,
    AuditLog,
    CryptoService,
    WhatsAppService,
    OnboardingService,
    GeminiService,
    OpenAIService,
    LlmService,
    KnowledgeIngest,
    KnowledgeSearch,
    DeskService,
    AuthService,
    AdminUsers,
    AdminSessionGuard,
    WebhookInbox,
    InboundEmailService,
    WebhookJobs,
    RATE_LIMIT_STORE,
    SIGNUP_ABUSE,
    GOOGLE_AUTH,
  ],
})
export class CoreModule {}
