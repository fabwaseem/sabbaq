import { Module } from "@nestjs/common";
import { AdminSessionController } from "./admin-session.controller";
import { AdminAuditController } from "./admin-audit.controller";
import { AdminFlagsController } from "./admin-flags.controller";
import { AdminImpersonateController } from "./admin-impersonate.controller";
import { AdminOverviewController } from "./admin-overview.controller";
import { AdminInvitesController } from "./invites.controller";
import { AdminSupportController } from "./support.controller";
import { AdminAiController } from "./ai.controller";
import { AdminBillingController } from "./billing-admin.controller";
import { AdminFollowUpsController, AdminSalesController } from "./sales.controller";
import { AdminSiteController } from "./site.controller";
import { AdminMailController } from "./mail-admin.controller";
import { AdminAnnounceController, AnnouncementsController } from "./announce.controller";
import { AdminSystemController } from "./system.controller";
import { AdminSettingsController } from "./settings.controller";
import { AdminReportsController } from "./reports-admin.controller";
import { AdminSecurityController } from "./security.controller";
import { AdminWebhooksController } from "./webhooks.controller";
import { AdminWhatsappController } from "./whatsapp-admin.controller";
import { AdminMembershipsController, AdminUsersController } from "./users.controller";
import { AdminWorkspacesController } from "./admin-workspaces.controller";
import { AdminRollupController } from "./admin-rollup.controller";
import { AdminMeController } from "./admin-me.controller";
import { AdminSavedViewsController } from "./admin-saved-views.controller";
import { AdminTotpController } from "./admin-totp.controller";

@Module({
  controllers: [
    AdminSessionController,
    AdminMeController,
    AdminTotpController,
    AdminSavedViewsController,
    AdminAuditController,
    AdminFlagsController,
    AdminImpersonateController,
    AdminRollupController,
    AdminOverviewController,
    AdminWorkspacesController,
    AdminUsersController,
    AdminMembershipsController,
    AdminInvitesController,
    AdminSupportController,
    AdminWhatsappController,
    AdminWebhooksController,
    AdminAiController,
    AdminBillingController,
    AdminSalesController,
    AdminFollowUpsController,
    AdminSiteController,
    AdminMailController,
    AdminAnnounceController,
    AnnouncementsController,
    AdminSystemController,
    AdminSettingsController,
    AdminReportsController,
    AdminSecurityController,
  ],
})
export class AdminModule {}
