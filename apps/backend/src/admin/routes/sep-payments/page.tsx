import { defineRouteConfig } from "@medusajs/admin-sdk"
import {
  Alert,
  Badge,
  Button,
  Container,
  Heading,
  Input,
  Label,
  Select,
  Skeleton,
  StatusBadge,
  Table,
  Text,
} from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import { useEffect, useState } from "react"
import { Link, useSearchParams } from "react-router-dom"
import type { SepAttemptList } from "../../../workflows/order/sep-attempt-read"

type AttemptRow = SepAttemptList["attempts"][number]

const ALL_VALUE = "__all__"

function formatOutcome(attempt: Pick<AttemptRow, "outcome" | "failure_stage">) {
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

function outcomeColor(attempt: Pick<AttemptRow, "outcome" | "failure_stage">): "green" | "orange" | "red" | "blue" | "grey" {
  if (attempt.outcome === "order_confirmed") return "green"
  if (attempt.outcome === "wallet_credited") return "blue"
  if (attempt.outcome === "review") return "orange"
  if (attempt.outcome === "failed" || attempt.outcome === "unpaid") return "red"
  return "grey"
}

function toApiDate(value: string, endOfDay: boolean) {
  if (!value) return ""
  if (value.includes("T")) return value
  return `${value}${endOfDay ? "T23:59:59.999Z" : "T00:00:00.000Z"}`
}

function toDateInput(value: string) {
  if (!value) return ""
  return value.length >= 10 ? value.slice(0, 10) : value
}

function formatAmount(amount: number | null, currencyCode: string) {
  if (amount === null) return "Unavailable"
  return `${amount.toLocaleString("en-US")} ${currencyCode.toUpperCase()}`
}

function formatTimestamp(value: string | null) {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}

export default function SepPaymentsPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const q = searchParams.get("q") ?? ""
  const orderId = searchParams.get("order_id") ?? ""
  const createdFrom = searchParams.get("created_from") ?? ""
  const createdTo = searchParams.get("created_to") ?? ""
  const outcomeFilter = searchParams.get("outcome") ?? ""
  const discrepancyFilter = searchParams.get("discrepancy") ?? ""
  const cursor = searchParams.get("cursor") ?? ""

  const [qInput, setQInput] = useState(q)
  const [orderIdInput, setOrderIdInput] = useState(orderId)
  const [fromInput, setFromInput] = useState(toDateInput(createdFrom))
  const [toInput, setToInput] = useState(toDateInput(createdTo))
  const [outcomeInput, setOutcomeInput] = useState(outcomeFilter)
  const [discrepancyInput, setDiscrepancyInput] = useState(discrepancyFilter)

  useEffect(() => {
    setQInput(q)
    setOrderIdInput(orderId)
    setFromInput(toDateInput(createdFrom))
    setToInput(toDateInput(createdTo))
    setOutcomeInput(outcomeFilter)
    setDiscrepancyInput(discrepancyFilter)
  }, [q, orderId, createdFrom, createdTo, outcomeFilter, discrepancyFilter])

  const apiParams = new URLSearchParams()
  if (q) apiParams.set("q", q)
  if (orderId) apiParams.set("order_id", orderId)
  if (createdFrom) apiParams.set("created_from", toApiDate(createdFrom, false))
  if (createdTo) apiParams.set("created_to", toApiDate(createdTo, true))
  if (outcomeFilter) apiParams.set("outcome", outcomeFilter)
  if (discrepancyFilter) apiParams.set("discrepancy", discrepancyFilter)
  if (cursor) apiParams.set("cursor", cursor)
  const apiQuery = apiParams.toString()

  const listQuery = useQuery({
    queryKey: ["sep-attempts", apiQuery],
    queryFn: async (): Promise<SepAttemptList> => {
      const url = apiQuery ? `/admin/sep-attempts?${apiQuery}` : "/admin/sep-attempts"
      const response = await fetch(url, { cache: "no-store" })
      if (!response.ok) throw new Error(`SEP payments could not be loaded (HTTP ${response.status}).`)
      return response.json()
    },
  })

  const applyFilters = (next: {
    q: string
    order_id: string
    created_from: string
    created_to: string
    outcome: string
    discrepancy: string
  }) => {
    const params = new URLSearchParams()
    if (next.q) params.set("q", next.q)
    if (next.order_id) params.set("order_id", next.order_id)
    if (next.created_from) params.set("created_from", next.created_from)
    if (next.created_to) params.set("created_to", next.created_to)
    if (next.outcome) params.set("outcome", next.outcome)
    if (next.discrepancy) params.set("discrepancy", next.discrepancy)
    setSearchParams(params)
  }

  const updateCursor = (nextCursor: string | null) => {
    const params = new URLSearchParams(searchParams)
    if (nextCursor) params.set("cursor", nextCursor)
    else params.delete("cursor")
    setSearchParams(params)
  }

  const hasFilters = Boolean(q || orderId || createdFrom || createdTo || outcomeFilter || discrepancyFilter)
  const returnSearch = searchParams.toString() ? `?${searchParams.toString()}` : ""

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4">
        <div className="flex flex-col gap-y-0.5">
          <Heading level="h1">Payments</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            SEP payment attempts, including attempts without an order.
          </Text>
        </div>
        {orderId && (
          <div className="flex flex-wrap items-center gap-2">
            <Badge color="blue" size="2xsmall">Order filter: {orderId}</Badge>
            <Button size="small" variant="secondary" asChild>
              <Link to={`/orders/${encodeURIComponent(orderId)}`}>View order</Link>
            </Button>
          </div>
        )}
      </div>

      <form
        className="grid gap-4 px-6 py-4"
        onSubmit={(event) => {
          event.preventDefault()
          applyFilters({
            q: qInput,
            order_id: orderIdInput,
            created_from: fromInput,
            created_to: toInput,
            outcome: outcomeInput,
            discrepancy: discrepancyInput,
          })
        }}
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-q" size="small" weight="plus">
              Exact identifier
            </Label>
            <Input
              id="sep-payments-q"
              name="q"
              size="small"
              maxLength={128}
              type="text"
              value={qInput}
              onChange={(event) => setQInput(event.target.value)}
              placeholder="Tracking code, transaction, attempt, cart, payment, or order"
            />
          </div>
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-order-id" size="small" weight="plus">
              Order ID (exact)
            </Label>
            <Input
              id="sep-payments-order-id"
              name="order_id"
              size="small"
              maxLength={128}
              type="text"
              value={orderIdInput}
              onChange={(event) => setOrderIdInput(event.target.value)}
              placeholder="order_..."
            />
          </div>
        </div>

        <div className="grid gap-4 md:grid-cols-4">
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-from" size="small" weight="plus">
              Created from (UTC)
            </Label>
            <Input
              id="sep-payments-from"
              name="created_from"
              size="small"
              type="date"
              value={fromInput}
              onChange={(event) => setFromInput(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-to" size="small" weight="plus">
              Created through (UTC)
            </Label>
            <Input
              id="sep-payments-to"
              name="created_to"
              size="small"
              type="date"
              value={toInput}
              onChange={(event) => setToInput(event.target.value)}
            />
          </div>
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-outcome" size="small" weight="plus">
              Outcome
            </Label>
            <Select
              size="small"
              value={outcomeInput || ALL_VALUE}
              onValueChange={(value) => setOutcomeInput(value === ALL_VALUE ? "" : value)}
            >
              <Select.Trigger id="sep-payments-outcome" aria-label="Outcome">
                <Select.Value placeholder="All outcomes" />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={ALL_VALUE}>All outcomes</Select.Item>
                <Select.Item value="order_confirmed">Order confirmed</Select.Item>
                <Select.Item value="unpaid">Unpaid</Select.Item>
                <Select.Item value="pending">Pending</Select.Item>
                <Select.Item value="wallet_credited">Wallet credited</Select.Item>
                <Select.Item value="review">Review</Select.Item>
                <Select.Item value="failed">Failed</Select.Item>
              </Select.Content>
            </Select>
          </div>
          <div className="flex flex-col gap-y-1.5">
            <Label htmlFor="sep-payments-discrepancy" size="small" weight="plus">
              Discrepancy
            </Label>
            <Select
              size="small"
              value={discrepancyInput || ALL_VALUE}
              onValueChange={(value) => setDiscrepancyInput(value === ALL_VALUE ? "" : value)}
            >
              <Select.Trigger id="sep-payments-discrepancy" aria-label="Discrepancy">
                <Select.Value placeholder="Any" />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={ALL_VALUE}>Any</Select.Item>
                <Select.Item value="mismatch">Disputed</Select.Item>
                <Select.Item value="clear">No recorded dispute</Select.Item>
              </Select.Content>
            </Select>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button size="small" type="submit">Apply filters</Button>
          {hasFilters && (
            <Button
              size="small"
              type="button"
              variant="secondary"
              onClick={() => setSearchParams(new URLSearchParams())}
            >
              Clear filters
            </Button>
          )}
        </div>
      </form>

      <div>
        {listQuery.isPending && (
          <div className="flex flex-col gap-y-3 px-6 py-4" role="status" aria-live="polite">
            <Text size="small" className="text-ui-fg-subtle">Loading SEP payments…</Text>
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
            <Skeleton className="h-8 w-full" />
          </div>
        )}

        {listQuery.isError && (
          <div className="px-6 py-4">
            <Alert variant="error">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Text size="small">{listQuery.error.message}</Text>
                <Button size="small" variant="secondary" onClick={() => listQuery.refetch()}>
                  Retry
                </Button>
              </div>
            </Alert>
          </div>
        )}

        {listQuery.data && !listQuery.isError && (
          <>
            {listQuery.data.attempts.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-y-2 px-6 py-12 text-center">
                <Text size="small" weight="plus">No matching SEP payment attempts</Text>
                <Text size="small" className="text-ui-fg-subtle">
                  {hasFilters
                    ? "Try adjusting or clearing your exact search or filters."
                    : "SEP payment attempts will appear here once initiated."}
                </Text>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <Table>
                  <Table.Header>
                    <Table.Row>
                      <Table.HeaderCell>Attempt / Tracking</Table.HeaderCell>
                      <Table.HeaderCell>Outcome</Table.HeaderCell>
                      <Table.HeaderCell>Amount</Table.HeaderCell>
                      <Table.HeaderCell>Order</Table.HeaderCell>
                      <Table.HeaderCell>Transaction</Table.HeaderCell>
                      <Table.HeaderCell>Timestamp</Table.HeaderCell>
                    </Table.Row>
                  </Table.Header>
                  <Table.Body>
                    {listQuery.data.attempts.map((attempt) => (
                      <Table.Row key={attempt.attempt_id}>
                        <Table.Cell className="align-top">
                          <div className="flex flex-col gap-y-0.5 py-1">
                            <Link
                              className="txt-compact-small-plus text-ui-fg-interactive hover:underline break-all"
                              to={`/sep-payments/${encodeURIComponent(attempt.attempt_id)}`}
                              state={{ returnSearch }}
                            >
                              {attempt.store_tracking_code}
                            </Link>
                            <Text size="xsmall" className="text-ui-fg-subtle break-all">
                              {attempt.attempt_id}
                            </Text>
                            {attempt.matched_identifiers.length > 0 && (
                              <Text size="xsmall" className="text-ui-fg-muted">
                                Matched: {attempt.matched_identifiers.map((field) => field.replace(/_/g, " ")).join(", ")}
                              </Text>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="align-top">
                          <div className="flex flex-wrap items-center gap-1.5 py-1">
                            <StatusBadge color={outcomeColor(attempt)}>{formatOutcome(attempt)}</StatusBadge>
                            {attempt.discrepancy && <Badge color="red" size="2xsmall">Disputed</Badge>}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="align-top whitespace-nowrap">
                          <Text size="small" className="py-1">
                            {formatAmount(attempt.amount, attempt.currency_code)}
                          </Text>
                        </Table.Cell>
                        <Table.Cell className="align-top">
                          <div className="py-1">
                            {attempt.order_id ? (
                              <Link
                                className="txt-compact-small text-ui-fg-interactive hover:underline break-all"
                                to={`/orders/${encodeURIComponent(attempt.order_id)}`}
                              >
                                {attempt.order_display_id ? `#${attempt.order_display_id}` : attempt.order_id}
                              </Link>
                            ) : (
                              <Text size="small" className="text-ui-fg-muted">No order</Text>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="align-top break-all">
                          <div className="py-1">
                            {attempt.trx ? (
                              <Text size="small">{attempt.trx}</Text>
                            ) : (
                              <Text size="small" className="text-ui-fg-muted">Not received yet</Text>
                            )}
                          </div>
                        </Table.Cell>
                        <Table.Cell className="align-top">
                          <div className="flex flex-col gap-y-0.5 py-1">
                            <Text size="small">{formatTimestamp(attempt.created_at)}</Text>
                            {attempt.last_activity_at && (
                              <Text size="xsmall" className="text-ui-fg-subtle">
                                Last activity: {formatTimestamp(attempt.last_activity_at)}
                              </Text>
                            )}
                          </div>
                        </Table.Cell>
                      </Table.Row>
                    ))}
                  </Table.Body>
                </Table>
              </div>
            )}

            <div className="border-ui-border-base flex items-center justify-between border-t px-6 py-4">
              <Text size="small" className="text-ui-fg-subtle">
                Showing {listQuery.data.attempts.length} {listQuery.data.attempts.length === 1 ? "attempt" : "attempts"}
                {cursor ? " (next page)" : ""}
              </Text>
              <div className="flex items-center gap-2">
                {cursor && (
                  <Button size="small" variant="secondary" onClick={() => updateCursor(null)}>
                    First page
                  </Button>
                )}
                {listQuery.data.next_cursor && (
                  <Button size="small" variant="secondary" onClick={() => updateCursor(listQuery.data.next_cursor)}>
                    Next page
                  </Button>
                )}
              </div>
            </div>
          </>
        )}
      </div>
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "Payments",
})
