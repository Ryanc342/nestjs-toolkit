import type { WorkOrderView } from "../../../contracts/work-order";
import { OrderList } from "./order-list";

export const dynamic = "force-dynamic";

export default async function DispatchPage() {
  const api = process.env.ORDERS_API_URL ?? "http://127.0.0.1:3101";
  const orders = await Promise.all(["q1", "s1", "c1"].map(async (id): Promise<WorkOrderView> => {
    const response = await fetch(`${api}/orders/${id}`, { cache: "no-store" });
    if (!response.ok) throw new Error("Could not load dispatch orders");
    return response.json();
  }));
  return <section aria-labelledby="dispatch-title">
    <h1 id="dispatch-title">Dispatch desk</h1>
    <OrderList orders={orders} />
  </section>;
}
