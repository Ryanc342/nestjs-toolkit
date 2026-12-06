export type WorkOrderStatus = "queued" | "scheduled" | "completed" | "cancelled";

export interface WorkOrderView {
  id: string;
  status: WorkOrderStatus;
  canCancel: boolean;
}
