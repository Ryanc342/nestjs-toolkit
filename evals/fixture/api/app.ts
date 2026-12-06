import "reflect-metadata";
import { Module } from "@nestjs/common";
import { NestFactory } from "@nestjs/core";
import { JobsModule } from "./jobs/jobs.module";
import { OrdersModule } from "./orders/orders.module";

@Module({ imports: [OrdersModule, JobsModule] })
class AppModule {}

export function createApp() {
  return NestFactory.create(AppModule, { logger: false });
}
