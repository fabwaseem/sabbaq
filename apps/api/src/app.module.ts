import { Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { RATE_LIMIT_STORE, PostgresRateWindowStore } from "./rate-limit";
import { SIGNUP_ABUSE, SignupAbuse } from "./signup-abuse";
import { GOOGLE_AUTH, GoogleAuth } from "./google-auth";
import { DeskController } from "./desk.controller";
import { AdminSessionController } from "./admin/admin-session.controller";
import { AdminAuditController } from "./admin/admin-audit.controller";
import { AdminFlagsController } from "./admin/admin-flags.controller";
import { AdminImpersonateController } from "./admin/admin-impersonate.controller";
import { AdminOverviewController } from "./admin/admin-overview.controller";
import { AdminInvitesController } from "./admin/invites.controller";
import { AdminSupportController } from "./admin/support.controller";
import { AdminAiController } from "./admin/ai.controller";
import { AdminBillingController } from "./admin/billing-admin.controller";
import { AdminFollowUpsController, AdminSalesController } from "./admin/sales.controller";
import { AdminSiteController } from "./admin/site.controller";
import { AdminMailController } from "./admin/mail-admin.controller";
import { AdminAnnounceController, AnnouncementsController } from "./admin/announce.controller";
import { AdminSystemController } from "./admin/system.controller";
import { AdminSettingsController } from "./admin/settings.controller";
import { AdminReportsController } from "./admin/reports-admin.controller";
import { AdminSecurityController } from "./admin/security.controller";
import { AdminWebhooksController } from "./admin/webhooks.controller";
import { AdminWhatsappController } from "./admin/whatsapp-admin.controller";
import { AdminMembershipsController, AdminUsersController } from "./admin/users.controller";
import { AdminWorkspacesController } from "./admin/admin-workspaces.controller";
import { AdminRollupController } from "./admin/admin-rollup.controller";
import { AdminMeController } from "./admin/admin-me.controller";
import { AdminSavedViewsController } from "./admin/admin-saved-views.controller";
import { AdminTotpController } from "./admin/admin-totp.controller";
import { AdminSessionGuard } from "./admin/admin-perm";
import { AdminUsers } from "./admin/admin-users";
import { AuditLog } from "./audit";
import { DemoRequestAdminController, PublicDemoController } from "./public-demo.controller";
import { AuthService } from "./auth.service";
import { DeskGuard } from "./desk.guard";
import { DeskService } from "./desk.service";
import { ProductAuthGuard } from "./product-auth.guard";
import { GeminiService } from "./gemini";
import { LlmService } from "./llm";
import { OpenAIService } from "./openai";
import { CryptoService } from "./crypto.service";
import { KnowledgeIngest } from "./knowledge-ingest";
import { KnowledgeSearch } from "./knowledge-search";
import { objectStoreFromEnv } from "./object-store";
import { OnboardingService } from "./onboarding";
import { PrismaService } from "./prisma.service";
import { WhatsAppService } from "./whatsapp";
import { PrismaWebhookStore, WebhookInbox } from "./webhook-inbox";
import { InboundEmailService } from "./inbound-email";
import { WebhookJobs } from "./webhook-jobs";
import { AdminSystemScopeInterceptor } from "./admin-system-scope.interceptor";
import { WorkspaceScopeInterceptor } from "./workspace-scope.interceptor";

@Module({
  controllers: [DeskController, PublicDemoController, DemoRequestAdminController, AdminSessionController, AdminMeController, AdminTotpController, AdminSavedViewsController, AdminAuditController, AdminFlagsController, AdminImpersonateController, AdminRollupController, AdminOverviewController, AdminWorkspacesController, AdminUsersController, AdminMembershipsController, AdminInvitesController, AdminSupportController, AdminWhatsappController, AdminWebhooksController, AdminAiController, AdminBillingController, AdminSalesController, AdminFollowUpsController, AdminSiteController, AdminMailController, AdminAnnounceController, AnnouncementsController, AdminSystemController, AdminSettingsController, AdminReportsController, AdminSecurityController],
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
})
export class AppModule {}
