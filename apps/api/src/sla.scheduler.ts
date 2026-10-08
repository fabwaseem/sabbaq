import { Injectable, OnModuleDestroy, OnModuleInit } from "@nestjs/common";
import { schedulerEnabled } from "@awwal/core";
import { DeskService } from "./desk.service";

@Injectable()
export class SlaScheduler implements OnModuleInit, OnModuleDestroy {
  private timer: NodeJS.Timeout | null = null;

  constructor(private readonly desk: DeskService) {}

  onModuleInit() {
    if (!schedulerEnabled()) return;
    this.timer = setInterval(() => {
      void this.desk.runSlaCheck().catch(() => undefined);
      void this.desk.runTokenHealth().catch(() => undefined);
    }, 5_000);
  }

  onModuleDestroy() {
    if (this.timer) clearInterval(this.timer);
  }
}
