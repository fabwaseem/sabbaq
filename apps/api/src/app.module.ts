import { Module } from "@nestjs/common";
import { AdminModule } from "./modules/admin/admin.module";
import { CoreModule } from "./modules/core/core.module";
import { DemoModule } from "./modules/demo/demo.module";
import { DeskModule } from "./modules/desk/desk.module";

@Module({
  imports: [CoreModule, DeskModule, DemoModule, AdminModule],
})
export class AppModule {}
