import type { WorkOrderView } from "../contracts/work-order";

// Existing consumers import these two columns in this order.
export function dispatchRow(order: WorkOrderView): string {
  return [order.id, order.status].join(",");
}
