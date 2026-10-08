import { Module } from "@nestjs/common";
import { APP_GUARD, APP_INTERCEPTOR } from "@nestjs/core";
import { DeskController } from "./desk.controller";
import { AdminDemoDeskController } from "./admin-demo.controller";
import { DemoRequestAdminController, PublicDemoController } from "./public-demo.controller";
import { AuthService } from "./auth.service";
import { DeskGuard } from "./desk.guard";
import { DeskService } from "./desk.service";
import { ProductAuthGuard } from "./product-auth.guard";
import { GeminiService } from "./gemini";
import { LlmService } from "./llm";
import { OpenAIService } from "./openai";
import { CryptoService } from "./crypto.service";
import { OnboardingService } from "./onboarding";
import { PrismaService } from "./prisma.service";
import { SlaScheduler } from "./sla.scheduler";
import { WhatsAppService } from "./whatsapp";
import { WorkspaceScopeInterceptor } from "./workspace-scope.interceptor";

@Module({
  controllers: [DeskController, PublicDemoController, DemoRequestAdminController, AdminDemoDeskController],
  providers: [
    PrismaService,
    CryptoService,
    WhatsAppService,
    OnboardingService,
    GeminiService,
    OpenAIService,
    LlmService,
    DeskService,
    AuthService,
    SlaScheduler,
    { provide: APP_GUARD, useClass: DeskGuard },
    { provide: APP_GUARD, useClass: ProductAuthGuard },
    { provide: APP_INTERCEPTOR, useClass: WorkspaceScopeInterceptor },
  ],
})
export class AppModule {}
