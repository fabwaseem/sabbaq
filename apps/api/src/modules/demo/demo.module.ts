import { Module } from "@nestjs/common";
import { DemoRequestAdminController, PublicDemoController } from "./public-demo.controller";

@Module({
  controllers: [PublicDemoController, DemoRequestAdminController],
})
export class DemoModule {}
