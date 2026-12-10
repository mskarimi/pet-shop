import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Button, Container, Heading, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import type { SepShipmentWorklist } from "../../workflows/order/sep-shipment-contract"

export default function SepShipmentWorklistWidget() {
  const [cursor, setCursor] = useState<string | null>(null)
  const orders = useQuery({
    queryKey: ["sep-shipment-worklist", cursor],
    queryFn: async (): Promise<SepShipmentWorklist> => {
      const response = await fetch(`/admin/sep-shipment-worklist${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`)
      if (!response.ok) throw new Error("Shipment worklist could not be loaded.")
      return response.json()
    },
  })
  return (
    <Container className="flex flex-col gap-y-3">
      <Heading level="h2">SEP orders eligible for shipment</Heading>
      {orders.isPending && <Text>Checking SEP orders…</Text>}
      {orders.isError && <Text role="alert">{orders.error.message}</Text>}
      {orders.data && !orders.isError && <>
        {!orders.data.order_ids.length && <Text>No eligible SEP orders on this page.</Text>}
        <ul className="space-y-1">
          {orders.data.order_ids.map((id) => <li key={id}><Link className="underline" to={`/orders/${id}`}>{id}</Link></li>)}
        </ul>
        <div className="flex gap-2">
          {cursor && <Button variant="secondary" onClick={() => setCursor(null)}>First page</Button>}
          {orders.data.next_cursor && <Button variant="secondary" onClick={() => setCursor(orders.data.next_cursor)}>Next page</Button>}
        </div>
      </>}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.list.before" })
