import { BadRequestException, Controller, Get, Header, Query, UseGuards } from "@nestjs/common";
import { goLiveMail, mailLocale, trialEndingMail, welcomeMail, type MailLocale } from "../mail/mailer";
import { PrismaService } from "../common/prisma.service";
import { withSystemScope } from "../workspace/workspace-scope";
import { AdminPerm, AdminSessionGuard } from "./admin-perm";

const KINDS = ["welcome", "trial_3d", "trial_1d", "golive"] as const;
type MailKind = (typeof KINDS)[number];

export function previewLifecycle(kind: MailKind, locale: MailLocale): { subject: string; text: string } {
  if (kind === "welcome") return welcomeMail({ brand: "Marina Homes", link: "https://app.getsabbaq.com/onboarding", locale });
  if (kind === "golive") return goLiveMail({ brand: "Marina Homes", link: "https://app.getsabbaq.com/", locale });
  return trialEndingMail({
    brand: "Marina Homes",
    daysLeft: kind === "trial_1d" ? 1 : 3,
    endsOn: "13 Oct 2026",
    link: "https://app.getsabbaq.com/billing",
    locale,
  });
}

@Controller("admin/mail")
@UseGuards(AdminSessionGuard)
export class AdminMailController {
  constructor(private readonly prisma: PrismaService) {}

  @Get()
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.read")
  async list() {
    const rows = await withSystemScope(async () =>
      this.prisma.mailLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
        select: { id: true, workspaceId: true, kind: true, createdAt: true },
      }),
    );
    return { ok: true as const, mail: rows };
  }

  @Get("preview")
  @Header("Cache-Control", "no-store")
  @AdminPerm("sales.read")
  preview(@Query("kind") kind?: string, @Query("locale") locale?: string) {
    if (!KINDS.includes(kind as MailKind)) throw new BadRequestException({ ok: false, error: "kind" });
    return { ok: true as const, ...previewLifecycle(kind as MailKind, mailLocale(locale)) };
  }
}
