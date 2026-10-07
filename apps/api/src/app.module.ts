import { Module } from "@nestjs/common";
import { APP_GUARD } from "@nestjs/core";
import { DeskController } from "./desk.controller";
import { DeskGuard } from "./desk.guard";
import { DeskService } from "./desk.service";
import { GeminiService } from "./gemini";
import { CryptoService } from "./crypto.service";
import { OnboardingService } from "./onboarding";
import { PrismaService } from "./prisma.service";
import { SlaScheduler } from "./sla.scheduler";
import { WhatsAppService } from "./whatsapp";

@Module({
  controllers: [DeskController],
  providers: [
    PrismaService,
    CryptoService,
    WhatsAppService,
    OnboardingService,
    GeminiService,
    DeskService,
    SlaScheduler,
    { provide: APP_GUARD, useClass: DeskGuard },
  ],
})
export class AppModule {}
