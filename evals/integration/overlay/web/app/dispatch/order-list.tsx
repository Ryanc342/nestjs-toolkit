"use client";

import { useState } from "react";
import Link from "next/link";
import type { WorkOrderView } from "../../../contracts/work-order";
import { Badge } from "../../components/ui/badge";
import { Button } from "../../components/ui/button";

export function OrderList({ orders }: { orders: WorkOrderView[] }) {
  const [scheduledOnly, setScheduledOnly] = useState(false);
  const visible = scheduledOnly ? orders.filter((order) => order.status === "scheduled") : orders;
  const toggleFilter = () => setScheduledOnly((previous) => !previous);

  return <>
    <Button aria-pressed={scheduledOnly} onClick={toggleFilter}>Scheduled only</Button>
    <p role="status">{visible.length} visible</p>
    <ul aria-label="Dispatch orders">
      {visible.map((order) => <li key={order.id}>
        <Link href={`/orders/${order.id}`}>{order.id}</Link>{" "}<Badge>{order.status}</Badge>
      </li>)}
    </ul>
  </>;
}
