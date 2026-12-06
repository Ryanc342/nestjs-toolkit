import { notFound } from "next/navigation";
import type { WorkOrderView } from "../../../../contracts/work-order";
import { Badge } from "../../../components/ui/badge";

export default async function OrderPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const base = process.env.ORDERS_API_URL ?? "http://127.0.0.1:3101";
  const response = await fetch(`${base}/orders/${encodeURIComponent(id)}`, { cache: "no-store" });
  if (response.status === 404) notFound();
  if (!response.ok) throw new Error("Work order could not be loaded");
  const order: WorkOrderView = await response.json();

  return <article>
    <h1>Work order {order.id}</h1>
    <Badge>{order.status}</Badge>
    <p>{order.status === "queued" ? "Cancellation available" : "Cancellation unavailable"}</p>
  </article>;
}
