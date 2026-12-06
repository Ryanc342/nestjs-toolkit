import { ConflictException, Injectable, NotFoundException } from "@nestjs/common";
import type { WorkOrderStatus, WorkOrderView } from "../../contracts/work-order";

interface StoredOrder {
  id: string;
  status: WorkOrderStatus;
  visitAt?: Date;
  dispatchNote: string;
}

function canCancel(status: WorkOrderStatus): boolean {
  return status === "queued";
}

@Injectable()
export class OrdersService {
  private readonly orders = new Map<string, StoredOrder>([
    ["q1", { id: "q1", status: "queued", dispatchNote: "Desk A" }],
    ["s1", {
      id: "s1",
      status: "scheduled",
      visitAt: new Date("2026-05-04T09:30:00+08:00"),
      dispatchNote: "Desk B"
    }],
    ["c1", { id: "c1", status: "completed", dispatchNote: "Archive" }]
  ]);

  private find(id: string): StoredOrder {
    const order = this.orders.get(id);
    if (!order) throw new NotFoundException("Unknown work order");
    return order;
  }

  get(id: string): WorkOrderView {
    const order = this.find(id);
    return { id: order.id, status: order.status, canCancel: canCancel(order.status) };
  }

  cancel(id: string): WorkOrderView {
    const order = this.find(id);
    if (!canCancel(order.status)) throw new ConflictException("Order cannot be cancelled");
    order.status = "cancelled";
    return this.get(id);
  }
}
