import { Injectable, Module } from "@nestjs/common";
import { OrdersModule } from "../orders/orders.module";
import { OrdersService } from "../orders/orders.service";

@Injectable()
export class CancellationJob {
  constructor(private readonly orders: OrdersService) {}

  handle(message: { orderId: string }): "applied" | "skipped" {
    if (this.orders.get(message.orderId).status !== "queued") return "skipped";
    this.orders.cancel(message.orderId);
    return "applied";
  }
}

@Module({ imports: [OrdersModule], providers: [CancellationJob], exports: [CancellationJob] })
export class JobsModule {}
