import { Alert, Button, Container, Copy, Heading, StatusBadge, Text } from "@medusajs/ui"
import type { ReactNode } from "react"
import { Link } from "react-router-dom"
import type { SepAttemptDetail } from "../../workflows/order/sep-attempt-read"

type Observation = NonNullable<NonNullable<SepAttemptDetail["confirmation"]>["value"]>

function formatOutcome(attempt: Pick<SepAttemptDetail, "outcome" | "failure_stage">) {
  if (attempt.failure_stage === "link_issuance") {
    return attempt.outcome === "review"
      ? "Review · Payment link could not be issued"
      : "Payment link could not be issued"
  }
  switch (attempt.outcome) {
    case "order_confirmed": return "Order confirmed"
    case "unpaid": return "Unpaid"
    case "wallet_credited": return "Wallet credited"
    case "review": return "Review"
    case "failed": return "Failed"
    default: return "Pending"
  }
}

function outcomeColor(attempt: Pick<SepAttemptDetail, "outcome">): "green" | "orange" | "red" | "blue" | "grey" {
  if (attempt.outcome === "order_confirmed") return "green"
  if (attempt.outcome === "wallet_credited") return "blue"
  if (attempt.outcome === "review") return "orange"
  if (attempt.outcome === "failed" || attempt.outcome === "unpaid") return "red"
  return "grey"
}

function comparisonColor(comparison: Observation["comparison"]): "green" | "red" | "grey" {
  if (comparison === "match") return "green"
  if (comparison === "mismatch") return "red"
  return "grey"
}

function formatAmount(amount: number | null, currency: string) {
  if (amount === null) return "Unavailable"
  return `${amount.toLocaleString("en-US")} ${currency.toUpperCase()}`
}

function formatTimestamp(value: string | null) {
  if (!value) return "Unavailable"
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

function DetailRow({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="text-ui-fg-subtle grid grid-cols-1 items-center gap-1 px-6 py-3 sm:grid-cols-2">
      <Text size="small" weight="plus">{label}</Text>
      <div className="text-ui-fg-base flex flex-wrap items-center gap-1.5 break-all text-sm">
        {children}
      </div>
    </div>
  )
}

function EvidenceColumn({ heading, evidence }: { heading: string; evidence?: Observation | null }) {
  return (
    <section className="border-ui-border-base bg-ui-bg-subtle min-w-0 rounded-lg border p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Heading level="h3">{heading}</Heading>
        {evidence && (
          <StatusBadge color={comparisonColor(evidence.comparison)}>
            {evidence.comparison.replace(/_/g, " ")}
          </StatusBadge>
        )}
      </div>
      {evidence ? (
        <div className="mt-3 grid gap-2">
          <Text size="small" className="text-ui-fg-subtle">
            Operation: {evidence.operation ?? "Unknown"}
          </Text>
          <dl className="grid gap-1.5 text-sm">
            <div><dt className="text-ui-fg-subtle">Observed</dt><dd>{formatTimestamp(evidence.observed_at)}</dd></div>
            <div><dt className="text-ui-fg-subtle">Transaction</dt><dd className="break-all">{evidence.trx ?? "Unavailable"}</dd></div>
            <div><dt className="text-ui-fg-subtle">Amount (Rial)</dt><dd>{evidence.amount ?? "Unavailable"}</dd></div>
            <div><dt className="text-ui-fg-subtle">Terminal</dt><dd>{evidence.terminal ?? "Unavailable"}</dd></div>
            <div><dt className="text-ui-fg-subtle">Bank tracking code</dt><dd className="break-all">{evidence.bank_tracking_code ?? "Not received yet"}</dd></div>
            <div><dt className="text-ui-fg-subtle">Gateway state</dt><dd>{evidence.state ?? "Unavailable"}</dd></div>
            {(evidence.classification ?? evidence.outcome) && (
              <div>
                <dt className="text-ui-fg-subtle">Call outcome</dt>
                <dd>{evidence.classification ?? evidence.outcome}</dd>
              </div>
            )}
            <div><dt className="text-ui-fg-subtle">HTTP status</dt><dd>{evidence.http_status ?? "Unavailable"}</dd></div>
          </dl>
          {evidence.mismatches.length > 0 && (
            <Alert variant="error">
              <div className="grid gap-1">
                <Text size="small" weight="plus">Discrepancies</Text>
                <ul className="list-disc pl-4 text-sm">
                  {evidence.mismatches.map((mismatch) => (
                    <li className="break-words" key={mismatch.field}>
                      {mismatch.field}: expected {mismatch.expected}, received {mismatch.observed}
                    </li>
                  ))}
                </ul>
              </div>
            </Alert>
          )}
        </div>
      ) : (
        <Text size="small" className="text-ui-fg-muted mt-3">Insufficient evidence</Text>
      )}
    </section>
  )
}

export function SepAttemptEvidenceView({
  attempt,
  onRefresh,
  isRefreshing = false,
}: {
  attempt: SepAttemptDetail
  onRefresh?: () => void
  isRefreshing?: boolean
}) {
  const historyScope = attempt.history_total > attempt.history.length
    ? `showing latest ${attempt.history.length} of ${attempt.history_total}`
    : `showing ${attempt.history.length} of ${attempt.history_total}`

  return (
    <div className="flex flex-col gap-y-4">
      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
          <div className="flex flex-wrap items-center gap-2">
            <Heading level="h1">SEP payment attempt</Heading>
            <StatusBadge color={outcomeColor(attempt)}>{formatOutcome(attempt)}</StatusBadge>
          </div>
          {onRefresh && (
            <Button size="small" variant="secondary" disabled={isRefreshing} onClick={onRefresh}>
              {isRefreshing ? "Refreshing…" : "Refresh"}
            </Button>
          )}
        </div>

        <DetailRow label="Attempt ID">
          <Text size="small">{attempt.attempt_id}</Text>
          <Copy content={attempt.attempt_id} variant="mini" />
        </DetailRow>
        <DetailRow label="Store tracking code">
          <Text size="small" weight="plus">{attempt.store_tracking_code}</Text>
          <Copy content={attempt.store_tracking_code} variant="mini" />
        </DetailRow>
        <DetailRow label="Bank tracking code">
          {attempt.bank_tracking_code ? (
            <>
              <Text size="small">{attempt.bank_tracking_code}</Text>
              <Copy content={attempt.bank_tracking_code} variant="mini" />
            </>
          ) : (
            <Text size="small" className="text-ui-fg-muted">Not received yet</Text>
          )}
        </DetailRow>
        <DetailRow label="Gateway transaction">
          {attempt.trx ? (
            <>
              <Text size="small">{attempt.trx}</Text>
              <Copy content={attempt.trx} variant="mini" />
            </>
          ) : (
            <Text size="small" className="text-ui-fg-muted">Not received yet</Text>
          )}
        </DetailRow>
        <DetailRow label="Order">
          {attempt.order_id ? (
            <Link className="txt-compact-small text-ui-fg-interactive hover:underline" to={`/orders/${encodeURIComponent(attempt.order_id)}`}>
              {attempt.order_display_id ? `Order #${attempt.order_display_id}` : attempt.order_id}
            </Link>
          ) : (
            <Text size="small" className="text-ui-fg-muted">No order</Text>
          )}
        </DetailRow>
        <DetailRow label="Cart ID">
          <Text size="small">{attempt.cart_id}</Text>
          <Copy content={attempt.cart_id} variant="mini" />
        </DetailRow>
        <DetailRow label="Payment ID">
          {attempt.payment_id ? (
            <>
              <Text size="small">{attempt.payment_id}</Text>
              <Copy content={attempt.payment_id} variant="mini" />
            </>
          ) : (
            <Text size="small" className="text-ui-fg-muted">Unavailable</Text>
          )}
        </DetailRow>
        <DetailRow label="Created">
          <Text size="small">{formatTimestamp(attempt.created_at)}</Text>
        </DetailRow>
        <DetailRow label="Last activity">
          <Text size="small" className={attempt.last_activity_at ? undefined : "text-ui-fg-muted"}>
            {attempt.last_activity_at ? formatTimestamp(attempt.last_activity_at) : "No recorded activity"}
          </Text>
        </DetailRow>
        {attempt.wallet_transaction_id && (
          <DetailRow label="Wallet transaction">
            <Text size="small">
              {attempt.wallet_transaction_id}
              {attempt.wallet_reference ? ` (ref: ${attempt.wallet_reference})` : ""}
            </Text>
          </DetailRow>
        )}
        {attempt.shipment && (
          <DetailRow label="Shipment permission">
            <StatusBadge color={attempt.shipment.eligible ? "green" : "orange"}>
              {attempt.shipment.eligible
                ? "Permitted"
                : `On hold · ${attempt.shipment.reason?.replace(/_/g, " ") ?? "review"}`}
            </StatusBadge>
            {attempt.shipment.basis === "manual_approval" && (
              <Text size="small" className="text-ui-fg-subtle">Manual approval</Text>
            )}
          </DetailRow>
        )}
      </Container>

      {attempt.creation_failure && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">Link issuance failure</Heading>
          </div>
          <div className="px-6 py-4">
            <Alert variant="warning">
              Payment link could not be issued before any transaction or session was created.
            </Alert>
          </div>
          <DetailRow label="Requested"><Text size="small">{formatTimestamp(attempt.creation_failure.requested_at)}</Text></DetailRow>
          <DetailRow label="Observed"><Text size="small">{formatTimestamp(attempt.creation_failure.observed_at)}</Text></DetailRow>
          <DetailRow label="HTTP status"><Text size="small">{attempt.creation_failure.http_status ?? "Unavailable"}</Text></DetailRow>
          <DetailRow label="Outcome"><Text size="small">{attempt.creation_failure.outcome ?? "Unavailable"}</Text></DetailRow>
          <DetailRow label="Failure category"><Text size="small">{attempt.creation_failure.failure_category ?? "Unavailable"}</Text></DetailRow>
          <DetailRow label="Request sent">
            <Text size="small">
              {attempt.creation_failure.request_not_sent === true
                ? "Not sent"
                : attempt.creation_failure.request_not_sent === false
                  ? "Sent"
                  : "Unknown"}
            </Text>
          </DetailRow>
        </Container>
      )}

      <Container className="divide-y p-0">
        <div className="px-6 py-4">
          <Heading level="h2">Evidence comparison</Heading>
        </div>
        <div className="grid gap-4 p-6 md:grid-cols-3">
          <section className="border-ui-border-base bg-ui-bg-subtle min-w-0 rounded-lg border p-4">
            <Heading level="h3">Expected payment</Heading>
            <dl className="mt-3 grid gap-1.5 text-sm">
              <div><dt className="text-ui-fg-subtle">Transaction</dt><dd className="break-all">{attempt.expected.trx ?? "Not received yet"}</dd></div>
              <div><dt className="text-ui-fg-subtle">Amount</dt><dd>{formatAmount(attempt.expected.amount, attempt.expected.currency)}</dd></div>
              <div><dt className="text-ui-fg-subtle">Currency</dt><dd>{attempt.expected.currency}</dd></div>
              <div><dt className="text-ui-fg-subtle">Terminal</dt><dd>{attempt.expected.terminal ?? "Unavailable"}</dd></div>
              <div><dt className="text-ui-fg-subtle">Bank tracking code</dt><dd className="break-all">{attempt.expected.bank_tracking_code ?? "Not received yet"}</dd></div>
            </dl>
          </section>
          <EvidenceColumn
            heading={attempt.confirmation?.source === "legacy" ? "Legacy confirmation" : "Payment confirmation"}
            evidence={attempt.confirmation?.value}
          />
          <EvidenceColumn heading="Latest inquiry" evidence={attempt.latest_inquiry?.value} />
        </div>
        {attempt.shipment_inquiry && attempt.shipment_inquiry.call_id !== attempt.latest_inquiry?.call_id && (
          <div className="p-6">
            <EvidenceColumn heading="Shipment decision inquiry" evidence={attempt.shipment_inquiry.value} />
          </div>
        )}
      </Container>

      <Container className="divide-y p-0">
        <div className="flex flex-wrap items-center justify-between gap-2 px-6 py-4">
          <Heading level="h2">Gateway call history</Heading>
          <Text size="small" className="text-ui-fg-subtle">{historyScope}</Text>
        </div>
        <div className="px-6 py-4">
          {attempt.history.length === 0 ? (
            <Text size="small" className="text-ui-fg-muted">No recorded verify or inquiry calls.</Text>
          ) : (
            <ul className="grid gap-2">
              {attempt.history.map((call) => (
                <li key={call.call_id}>
                  <details className="border-ui-border-base rounded-lg border p-3">
                    <summary className="txt-compact-small cursor-pointer">
                      {call.operation} · {formatTimestamp(call.requested_at)} · {call.completed_at ? "Recorded" : "Awaiting outcome"}
                    </summary>
                    <div className="mt-3">
                      <EvidenceColumn heading={call.call_id} evidence={call.evidence} />
                    </div>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </div>
      </Container>

      {attempt.operator_evidence && (
        <Container className="divide-y p-0">
          <div className="px-6 py-4">
            <Heading level="h2">Operator evidence</Heading>
          </div>
          <div className="px-6 py-4">
            <pre className="bg-ui-bg-subtle border-ui-border-base overflow-x-auto whitespace-pre-wrap break-words rounded-lg border p-3 text-xs">
              {JSON.stringify(attempt.operator_evidence, null, 2)}
            </pre>
          </div>
        </Container>
      )}
    </div>
  )
}
