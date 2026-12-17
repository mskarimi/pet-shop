import { defineWidgetConfig } from "@medusajs/admin-sdk"
import { Alert, Button, Drawer, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import type { SepShipmentWorklist } from "../../workflows/order/sep-shipment-contract"

export default function SepShipmentWorklistWidget() {
  const [open, setOpen] = useState(false)
  const [cursor, setCursor] = useState<string | null>(null)
  const orders = useQuery({
    queryKey: ["sep-shipment-worklist", cursor],
    enabled: open,
    retry: false,
    staleTime: 0,
    refetchOnWindowFocus: false,
    queryFn: async (): Promise<SepShipmentWorklist> => {
      const response = await fetch(
        `/admin/sep-shipment-worklist${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ""}`,
        {
          credentials: "include",
          cache: "no-store",
        },
      )
      if (!response.ok) throw new Error("Shipment worklist could not be loaded.")
      return response.json()
    },
  })

  const handleOpenChange = (nextOpen: boolean) => {
    setOpen(nextOpen)
    if (!nextOpen) {
      setCursor(null)
    }
  }

  const isLoading = orders.isPending || (orders.isFetching && !orders.data)

  return (
    <Drawer open={open} onOpenChange={handleOpenChange}>
      <div className="flex justify-end">
        <Drawer.Trigger asChild>
          <Button
            size="small"
            variant="secondary"
            type="button"
            data-testid="sep-shipment-worklist-open"
          >
            SEP shipment worklist
          </Button>
        </Drawer.Trigger>
      </div>
      <Drawer.Content data-testid="sep-shipment-worklist-drawer">
        <Drawer.Header>
          <Drawer.Title>SEP orders eligible for shipment</Drawer.Title>
          <Drawer.Description>
            Scans eligible SEP orders using an independent worklist cursor.
          </Drawer.Description>
        </Drawer.Header>
        <Drawer.Body
          className="flex flex-col gap-y-3 overflow-y-auto"
          data-testid="sep-shipment-worklist-body"
        >
          {isLoading && (
            <Text
              size="small"
              className="text-ui-fg-subtle"
              role="status"
              data-testid="sep-shipment-worklist-loading"
            >
              Checking SEP orders…
            </Text>
          )}
          {!isLoading && orders.isError && (
            <div className="flex flex-col items-start gap-y-2">
              <Alert variant="error" role="alert" data-testid="sep-shipment-worklist-error">
                {orders.error instanceof Error
                  ? orders.error.message
                  : "Shipment worklist could not be loaded."}
              </Alert>
              <Button
                size="small"
                variant="secondary"
                type="button"
                data-testid="sep-shipment-worklist-retry"
                onClick={() => void orders.refetch()}
              >
                Retry
              </Button>
            </div>
          )}
          {!isLoading && orders.data && !orders.isError && (
            <>
              {orders.data.order_ids.length === 0 ? (
                <div className="flex flex-col gap-y-1">
                  <Text
                    size="small"
                    className="text-ui-fg-subtle"
                    data-testid="sep-shipment-worklist-empty"
                  >
                    No eligible SEP orders on this page.
                  </Text>
                  {orders.data.next_cursor && (
                    <Text size="xsmall" className="text-ui-fg-muted">
                      More candidate records exist; use Next page to continue scanning.
                    </Text>
                  )}
                </div>
              ) : (
                <ul className="space-y-1.5" data-testid="sep-shipment-worklist-list">
                  {orders.data.order_ids.map((id) => (
                    <li key={id}>
                      <Link
                        className="underline"
                        to={`/orders/${id}`}
                        onClick={() => handleOpenChange(false)}
                      >
                        {id}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </>
          )}
        </Drawer.Body>
        <Drawer.Footer>
          {cursor !== null && (
            <Button
              size="small"
              variant="secondary"
              type="button"
              disabled={orders.isFetching}
              data-testid="sep-shipment-worklist-first"
              onClick={() => setCursor(null)}
            >
              First page
            </Button>
          )}
          {orders.data?.next_cursor && (
            <Button
              size="small"
              variant="secondary"
              type="button"
              disabled={orders.isFetching}
              data-testid="sep-shipment-worklist-next"
              onClick={() => setCursor(orders.data.next_cursor)}
            >
              Next page
            </Button>
          )}
          <Drawer.Close asChild>
            <Button size="small" variant="secondary" type="button">
              Close
            </Button>
          </Drawer.Close>
        </Drawer.Footer>
      </Drawer.Content>
    </Drawer>
  )
}

export const config = defineWidgetConfig({ zone: "order.list.before" })
