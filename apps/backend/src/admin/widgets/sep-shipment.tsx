import { defineWidgetConfig } from "@medusajs/admin-sdk"
import type { DetailWidgetProps, AdminOrder } from "@medusajs/framework/types"
import {
  Alert,
  Button,
  Checkbox,
  Container,
  Heading,
  Input,
  Label,
  Skeleton,
  StatusBadge,
  Text,
  Textarea,
} from "@medusajs/ui"
import { useMutation, useQuery } from "@tanstack/react-query"
import { useState } from "react"
import { Link } from "react-router-dom"
import type { SepShipmentReadiness, ShipmentHold } from "../../workflows/order/sep-shipment-contract"

const holds: Record<ShipmentHold, string> = {
  follow_up_not_due: "The scheduled follow-up inquiry is not due yet.",
  inquiry_unavailable: "The gateway was unavailable for all scheduled inquiries.",
  inquiry_insufficient: "The inquiry evidence is incomplete.",
  inquiry_pending: "A matching inquiry is pending.",
  review: "The gateway evidence requires review.",
  missing_evidence: "Required payment, capture or accounting evidence is missing.",
  settlement: "Order settlement is in progress or requires review.",
  canceled: "The order is canceled.",
  no_dispatchable_items: "All items have been dispatched.",
}

async function request<T>(path: string, body?: object): Promise<T> {
  const response = await fetch(
    path,
    body
      ? {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(body),
        }
      : undefined,
  )
  if (!response.ok) throw new Error(`SEP shipment request failed (HTTP ${response.status}).`)
  return response.status === 204 ? (undefined as T) : response.json()
}

export default function SepShipmentWidget({ data: order }: DetailWidgetProps<AdminOrder>) {
  const path = `/admin/orders/${encodeURIComponent(order.id)}/sep-shipment`
  const readiness = useQuery({
    queryKey: ["sep-shipment", order.id],
    queryFn: () => request<SepShipmentReadiness>(path),
    refetchInterval: 30_000,
  })
  const [reason, setReason] = useState("")
  const [terminal, setTerminal] = useState("")
  const [reference, setReference] = useState("")
  const [compared, setCompared] = useState(false)
  const action = useMutation({
    mutationFn: (kind: "annotate_terminal" | "retry_inquiry" | "approve_shipment") =>
      request<void>(path, {
        action: kind,
        reason: reason.trim(),
        ...(kind === "approve_shipment" ? { ...readiness.data?.approval_payment, evidence_reference: reference.trim() } : {}),
        ...(kind === "annotate_terminal" ? { terminal_code: terminal.trim() } : {}),
      }),
    onSuccess: async () => {
      setReason("")
      setTerminal("")
      setReference("")
      setCompared(false)
      await readiness.refetch()
    },
  })
  const current = readiness.data
  if (current && !current.sep) return null
  return (
    <Container className="divide-y p-0" data-testid="sep-shipment-widget">
      <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
        <div className="flex flex-wrap items-center gap-2">
          <Heading level="h2">Shipment permission</Heading>
          {current && !readiness.isError && (
            <>
              <StatusBadge color={current.eligible ? "green" : current.payment_outcome === "unpaid" ? "red" : "orange"}>
                {current.eligible ? "Permitted" : "On hold"}
              </StatusBadge>
              {current.payment_outcome === "unpaid" && (
                <StatusBadge color="red" data-testid="sep-shipment-unpaid-badge">
                  Unpaid
                </StatusBadge>
              )}
            </>
          )}
        </div>
        {current?.attempt_id && (
          <Button size="small" variant="secondary" asChild>
            <Link to={`/sep-payments?order_id=${encodeURIComponent(order.id)}`}>View payments</Link>
          </Button>
        )}
      </div>

      {readiness.isPending && (
        <div className="flex flex-col gap-y-2 px-6 py-4" role="status" aria-live="polite">
          <Text size="small" className="text-ui-fg-subtle">
            Checking shipment permission…
          </Text>
          <Skeleton className="h-5 w-1/2" />
        </div>
      )}

      {readiness.isError && (
        <div className="px-6 py-4">
          <Alert variant="error">Shipment permission could not be loaded.</Alert>
        </div>
      )}

      {current && !readiness.isError && (
        <>
          <div className="flex flex-col gap-y-2 px-6 py-4">
            {current.reason && (
              <Text size="small" data-testid="sep-shipment-hold-message">
                {current.hold_message ?? holds[current.reason] ?? "Review required."}
              </Text>
            )}
            {current.schedule && (
              <Text size="small" className="text-ui-fg-subtle">
                Schedule: {current.schedule === "two_check_30_60" ? "+30 / +60 minute checks" : "24-hour follow-up"}
                {current.follow_up_cycle ? ` · Cycle ${current.follow_up_cycle}` : ""}
              </Text>
            )}
            {current.follow_up_due_at && (
              <Text size="small" className="text-ui-fg-subtle">
                Follow-up due {new Date(current.follow_up_due_at).toLocaleString()}
              </Text>
            )}
            {current.next_check_at && (
              <Text size="small" className="text-ui-fg-subtle" data-testid="sep-shipment-next-check">
                Next check {new Date(current.next_check_at).toLocaleString()}
              </Text>
            )}
            {current.follow_up_checkpoints && current.follow_up_checkpoints.length > 0 && (
              <div className="border-ui-border-base bg-ui-bg-subtle mt-1 grid gap-1.5 rounded-lg border p-3">
                <Text size="xsmall" weight="plus">
                  Two-check inquiry schedule
                </Text>
                {current.follow_up_checkpoints.map((cp) => (
                  <Text key={cp.id} size="xsmall" className="text-ui-fg-subtle">
                    Check {cp.index} ({cp.id}): due {new Date(cp.due_at).toLocaleString()}
                    {cp.dispatched_at ? ` · dispatched ${new Date(cp.dispatched_at).toLocaleString()}` : ""}
                    {cp.outcome ? ` · ${cp.outcome}${cp.result ? ` (${cp.result})` : ""}` : " · pending"}
                  </Text>
                ))}
              </div>
            )}
            {current.latest_inquiry && (
              <Text size="small" className="text-ui-fg-subtle">
                Latest inquiry {current.latest_inquiry.observed_at && new Date(current.latest_inquiry.observed_at).toLocaleString()}
                {" · "}
                {current.latest_inquiry.state ?? current.latest_inquiry.outcome ?? "No gateway state"}
                {current.latest_inquiry.http_status && ` · HTTP ${current.latest_inquiry.http_status}`}
              </Text>
            )}
            {current.basis === "manual_approval" && (
              <Text size="small" className="text-ui-fg-subtle">
                Approved manually after three gateway failures.
              </Text>
            )}
            {current.operator_evidence && (
              <details className="border-ui-border-base rounded-lg border p-3">
                <summary className="txt-compact-small cursor-pointer">Operator evidence history</summary>
                <pre className="text-ui-fg-subtle mt-2 overflow-x-auto whitespace-pre-wrap break-all text-xs">
                  {JSON.stringify(current.operator_evidence, null, 2)}
                </pre>
              </details>
            )}
          </div>

          {(current.actions.annotate_terminal || current.actions.retry_inquiry || current.actions.approve_shipment) && (
            <div className="flex flex-col gap-y-3 px-6 py-4">
              <div className="flex flex-col gap-y-1.5">
                <Label htmlFor="sep-evidence-reason" size="small" weight="plus">
                  Reason
                </Label>
                <Textarea
                  id="sep-evidence-reason"
                  value={reason}
                  maxLength={500}
                  onChange={(event) => setReason(event.target.value)}
                />
              </div>

              {current.actions.annotate_terminal && (
                <div className="flex flex-col gap-y-2">
                  <Label htmlFor="sep-terminal-code" size="small" weight="plus">
                    Missing terminal code
                  </Label>
                  <Input
                    id="sep-terminal-code"
                    size="small"
                    inputMode="numeric"
                    value={terminal}
                    maxLength={32}
                    onChange={(event) => setTerminal(event.target.value)}
                  />
                  <div>
                    <Button
                      size="small"
                      variant="secondary"
                      disabled={!reason.trim() || !/^[0-9]{1,32}$/.test(terminal.trim()) || action.isPending}
                      onClick={() => action.mutate("annotate_terminal")}
                    >
                      Save terminal annotation
                    </Button>
                  </div>
                </div>
              )}

              {current.actions.retry_inquiry && (
                <div>
                  <Button
                    size="small"
                    variant="secondary"
                    disabled={!reason.trim() || action.isPending}
                    onClick={() => action.mutate("retry_inquiry")}
                  >
                    Queue an inquiry
                  </Button>
                </div>
              )}

              {current.actions.approve_shipment && current.approval_payment && (
                <div className="flex flex-col gap-y-2">
                  <Text size="small">
                    Transaction {current.approval_payment.trx} · {current.approval_payment.amount} IRR · Terminal{" "}
                    {current.approval_payment.terminal_code ?? "Unavailable"}
                  </Text>
                  <Label htmlFor="sep-evidence-reference" size="small" weight="plus">
                    Bank report or merchant portal reference
                  </Label>
                  <Input
                    id="sep-evidence-reference"
                    size="small"
                    value={reference}
                    maxLength={250}
                    onChange={(event) => {
                      setReference(event.target.value)
                      setCompared(false)
                    }}
                  />
                  <div className="flex items-center gap-x-2">
                    <Checkbox
                      id="sep-evidence-compared"
                      checked={compared}
                      onCheckedChange={(checked) => setCompared(checked === true)}
                    />
                    <Label htmlFor="sep-evidence-compared" size="small">
                      I compared the transaction, amount and available terminal against the referenced record.
                    </Label>
                  </div>
                  <div>
                    <Button
                      size="small"
                      disabled={!reason.trim() || !reference.trim() || !compared || action.isPending}
                      onClick={() => action.mutate("approve_shipment")}
                    >
                      Approve shipment
                    </Button>
                  </div>
                </div>
              )}

              {action.error && <Alert variant="error">{action.error.message}</Alert>}
              {action.isSuccess && <Alert variant="success">Evidence action recorded.</Alert>}
            </div>
          )}
        </>
      )}
    </Container>
  )
}

export const config = defineWidgetConfig({ zone: "order.details.before" })
