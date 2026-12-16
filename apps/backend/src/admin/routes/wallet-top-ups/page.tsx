import { SepOriginalResolution } from "../../widgets/sep-original-resolution"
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
  Table,
  Text,
} from "@medusajs/ui"
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query"
import { useState } from "react"
import type { AdminWalletTopUpsResponse } from "../../../api/admin/wallet-top-ups/route"

const PAGE_SIZE = 25
const ALL_STATUS = "__all__"

function statusColor(status: string): "green" | "orange" | "red" | "grey" | "blue" {
  switch (status) {
    case "succeeded":
    case "resolved_no_adjustment":
    case "resolved_adjusted":
      return "green"
    case "processing":
    case "open":
    case "insufficient_balance":
      return "orange"
    case "failed":
      return "red"
    default:
      return "grey"
  }
}

export default function WalletTopUpsAdminPage() {
  const queryClient = useQueryClient()
  const [searchInput, setSearchInput] = useState("")
  const [appliedSearch, setAppliedSearch] = useState("")
  const [statusFilter, setStatusFilter] = useState("")
  const [offset, setOffset] = useState(0)
  const [selectedTopUpId, setSelectedTopUpId] = useState<string | null>(null)
  const [selectedReviewId, setSelectedReviewId] = useState<string | null>(null)
  const [decisionType, setDecisionType] = useState<"no_adjustment" | "credit" | "debit">("no_adjustment")
  const [amountInput, setAmountInput] = useState("")
  const [reasonInput, setReasonInput] = useState("")
  const [evidenceInput, setEvidenceInput] = useState("")
  const [openKeyInput, setOpenKeyInput] = useState("")
  const [openSummaryInput, setOpenSummaryInput] = useState("")
  const [feedback, setFeedback] = useState<{ kind: "info" | "error"; message: string } | null>(null)

  const listQuery = useQuery({
    queryKey: ["admin-wallet-top-ups", appliedSearch, statusFilter, offset, PAGE_SIZE],
    queryFn: async (): Promise<AdminWalletTopUpsResponse> => {
      const params = new URLSearchParams()
      if (appliedSearch) params.set("q", appliedSearch)
      if (statusFilter) params.set("status", statusFilter)
      params.set("limit", String(PAGE_SIZE))
      params.set("offset", String(offset))
      const res = await fetch(`/admin/wallet-top-ups?${params.toString()}`, {
        cache: "no-store",
      })
      if (!res.ok) throw new Error(`Wallet top-ups failed to load (HTTP ${res.status}).`)
      return res.json()
    },
  })

  const openMutation = useMutation({
    mutationFn: async (input: { topUpId: string; key: string; summary: string }) => {
      const res = await fetch(`/admin/wallet-top-ups/${encodeURIComponent(input.topUpId)}/discrepancy-reviews`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          discrepancy_key: input.key,
          source: "admin_manual_review",
          summary: input.summary || undefined,
        }),
      })
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.message || `Failed to open review (HTTP ${res.status}).`)
      return body
    },
    onSuccess: async () => {
      setFeedback({ kind: "info", message: "Discrepancy review opened." })
      setOpenKeyInput("")
      setOpenSummaryInput("")
      await queryClient.invalidateQueries({ queryKey: ["admin-wallet-top-ups"] })
    },
    onError: (err: Error) => {
      setFeedback({ kind: "error", message: err.message })
      void queryClient.invalidateQueries({ queryKey: ["admin-wallet-top-ups"] })
    },
  })

  const resolveMutation = useMutation({
    mutationFn: async (input: {
      topUpId: string
      reviewId: string
      decision_type: "no_adjustment" | "credit" | "debit"
      amount?: number
      reason: string
      evidence_reference: string
    }) => {
      const res = await fetch(
        `/admin/wallet-top-ups/${encodeURIComponent(input.topUpId)}/discrepancy-reviews/${encodeURIComponent(input.reviewId)}/resolve`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            decision_type: input.decision_type,
            ...(input.amount !== undefined ? { amount: input.amount } : {}),
            reason: input.reason,
            evidence_reference: input.evidence_reference,
          }),
        },
      )
      const body = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(body.message || `Resolution failed (HTTP ${res.status}).`)
      return body
    },
    onSuccess: async () => {
      setFeedback({ kind: "info", message: "Discrepancy review decision recorded." })
      setSelectedReviewId(null)
      setAmountInput("")
      setReasonInput("")
      setEvidenceInput("")
      await queryClient.invalidateQueries({ queryKey: ["admin-wallet-top-ups"] })
    },
    onError: (err: Error) => {
      setFeedback({ kind: "error", message: err.message })
      void queryClient.invalidateQueries({ queryKey: ["admin-wallet-top-ups"] })
    },
  })

  const selectedTopUp = listQuery.data?.top_ups.find((item) => item.id === selectedTopUpId) ?? null
  const activeReview = selectedTopUp?.reviews.find((r) => r.id === selectedReviewId) ?? null
  const canAdjust = Boolean(listQuery.data?.can_adjust)
  const items = listQuery.data?.top_ups ?? []
  const totalCount = listQuery.data?.count ?? 0
  const hasFilters = Boolean(appliedSearch || statusFilter)
  const currentPage = Math.floor(offset / PAGE_SIZE) + 1
  const totalPages = Math.max(1, Math.ceil(totalCount / PAGE_SIZE))
  const rangeStart = items.length === 0 ? 0 : offset + 1
  const rangeEnd = offset + items.length

  return (
    <Container className="divide-y p-0">
      <div className="flex flex-col gap-3 px-6 py-4 md:flex-row md:items-center md:justify-between">
        <div>
          <Heading level="h1">Wallet Top-ups & Discrepancy Review</Heading>
          <Text size="small" className="text-ui-fg-subtle">
            Inspect SEP and mock wallet top-ups and record audited manual ledger adjustments.
          </Text>
        </div>
        <form
          className="flex flex-wrap items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault()
            setAppliedSearch(searchInput.trim())
            setOffset(0)
            setSelectedTopUpId(null)
            setSelectedReviewId(null)
          }}
        >
          <Input
            size="small"
            placeholder="Top-up ID, trx, bank code, customer, ref"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
          />
          <Select
            size="small"
            value={statusFilter || ALL_STATUS}
            onValueChange={(value) => {
              setStatusFilter(value === ALL_STATUS ? "" : value)
              setOffset(0)
              setSelectedTopUpId(null)
              setSelectedReviewId(null)
            }}
          >
            <Select.Trigger aria-label="Status">
              <Select.Value placeholder="All statuses" />
            </Select.Trigger>
            <Select.Content>
              <Select.Item value={ALL_STATUS}>All statuses</Select.Item>
              <Select.Item value="pending">Pending</Select.Item>
              <Select.Item value="processing">Processing</Select.Item>
              <Select.Item value="succeeded">Succeeded</Select.Item>
              <Select.Item value="failed">Failed</Select.Item>
              <Select.Item value="cancelled">Cancelled</Select.Item>
            </Select.Content>
          </Select>
          <Button size="small" type="submit" variant="secondary">
            Search
          </Button>
          {hasFilters && (
            <Button
              size="small"
              type="button"
              variant="transparent"
              onClick={() => {
                setSearchInput("")
                setAppliedSearch("")
                setStatusFilter("")
                setOffset(0)
                setSelectedTopUpId(null)
                setSelectedReviewId(null)
              }}
            >
              Clear filters
            </Button>
          )}
        </form>
      </div>

      {feedback && (
        <div className="px-6 py-3">
          <Alert variant={feedback.kind === "error" ? "error" : "info"}>{feedback.message}</Alert>
        </div>
      )}

      <div className="px-6 py-4">
        {listQuery.isPending ? (
          <div className="space-y-2">
            <Skeleton className="h-10 w-full" />
            <Skeleton className="h-10 w-full" />
          </div>
        ) : listQuery.isError ? (
          <Alert variant="error">{(listQuery.error as Error).message}</Alert>
        ) : items.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-y-2 py-10 text-center">
            <Text size="small" weight="plus">No matching wallet top-ups</Text>
            <Text size="small" className="text-ui-fg-subtle">
              {hasFilters
                ? "Try clearing or adjusting your exact identifier or status filter."
                : "Wallet top-up attempts will appear here once initiated."}
            </Text>
          </div>
        ) : (
          <>
            <Table>
              <Table.Header>
                <Table.Row>
                  <Table.HeaderCell>Top-up</Table.HeaderCell>
                  <Table.HeaderCell>Gateway / Status</Table.HeaderCell>
                  <Table.HeaderCell>Amount (IRR)</Table.HeaderCell>
                  <Table.HeaderCell>Original Credit</Table.HeaderCell>
                  <Table.HeaderCell>Discrepancy Review</Table.HeaderCell>
                  <Table.HeaderCell>Actions</Table.HeaderCell>
                </Table.Row>
              </Table.Header>
              <Table.Body>
                {items.map((item) => {
                  const openRev = item.reviews.find((r) =>
                    r.status === "open" || r.status === "insufficient_balance",
                  )
                  return (
                    <Table.Row key={item.id}>
                      <Table.Cell>
                        <div className="flex flex-col">
                          <Text size="small" weight="plus">{item.id}</Text>
                          <Text size="xsmall" className="text-ui-fg-subtle">{item.customer_id}</Text>
                          <Text size="xsmall" className="text-ui-fg-muted">{item.gateway_transaction_id ?? item.payment_reference}</Text>
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <div className="flex flex-wrap gap-1">
                          <Badge color="grey">{item.gateway}</Badge>
                          <Badge color={statusColor(item.status)}>{item.status}</Badge>
                          {item.issuance_state && <Badge color="blue">{item.issuance_state}</Badge>}
                        </div>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="small">{item.amount.toLocaleString("en-US")} IRR</Text>
                      </Table.Cell>
                      <Table.Cell>
                        <Text size="xsmall" className="text-ui-fg-subtle">
                          {item.store_credit_transaction_id ?? "None"}
                        </Text>
                      </Table.Cell>
                      <Table.Cell>
                        {openRev ? (
                          <Badge color={statusColor(openRev.status)}>{openRev.status}</Badge>
                        ) : item.reviews.length ? (
                          <Badge color="green">{item.reviews[0].status}</Badge>
                        ) : (
                          <Text size="xsmall" className="text-ui-fg-muted">None</Text>
                        )}
                      </Table.Cell>
                      <Table.Cell>
                        <Button
                          size="small"
                          variant="secondary"
                          onClick={() => {
                            setSelectedTopUpId(item.id)
                            setSelectedReviewId(openRev?.id ?? null)
                            setDecisionType(
                              openRev?.decision_type === "debit" ? "debit" : "no_adjustment",
                            )
                            setAmountInput(openRev?.approved_amount ? String(openRev.approved_amount) : "")
                            setFeedback(null)
                          }}
                        >
                          Inspect
                        </Button>
                      </Table.Cell>
                    </Table.Row>
                  )
                })}
              </Table.Body>
            </Table>

            <div className="border-ui-border-base mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4">
              <Text size="small" className="text-ui-fg-subtle">
                Showing {rangeStart}–{rangeEnd} of {totalCount} · Page {currentPage} of {totalPages}
              </Text>
              <div className="flex items-center gap-2">
                <Button
                  size="small"
                  variant="secondary"
                  disabled={offset === 0 || listQuery.isFetching}
                  onClick={() => {
                    setOffset((prev) => Math.max(0, prev - PAGE_SIZE))
                    setSelectedTopUpId(null)
                    setSelectedReviewId(null)
                  }}
                >
                  Previous
                </Button>
                <Button
                  size="small"
                  variant="secondary"
                  disabled={offset + items.length >= totalCount || listQuery.isFetching}
                  onClick={() => {
                    setOffset((prev) => prev + PAGE_SIZE)
                    setSelectedTopUpId(null)
                    setSelectedReviewId(null)
                  }}
                >
                  Next
                </Button>
              </div>
            </div>
          </>
        )}
      </div>

      {selectedTopUp && selectedTopUp.gateway === "sep" && (
        <SepOriginalResolution
          key={selectedTopUp.id}
          endpoint={`/admin/wallet-top-ups/${encodeURIComponent(selectedTopUp.id)}/original-resolution`}
          onResolved={() => { void listQuery.refetch() }}
          showUnauthorizedMessage
        />
      )}
      {selectedTopUp && (
        <div className="space-y-4 px-6 py-5">
          <div className="flex items-center justify-between">
            <Heading level="h2">Review Details · {selectedTopUp.id}</Heading>
            <Button size="small" variant="transparent" onClick={() => setSelectedTopUpId(null)}>
              Close
            </Button>
          </div>

          {!canAdjust && (
            <Alert variant="warning">
              {listQuery.data?.adjustment_access_message ||
                "Wallet discrepancy adjustment permission (wallet_top_up_adjustment:review_and_adjust) is required to open or resolve wallet discrepancy reviews."}
            </Alert>
          )}

          {selectedTopUp.reviews.length > 0 && (
            <div className="space-y-2">
              {selectedTopUp.reviews.map((rev) => (
                <div key={rev.id} className="border-ui-border-base rounded-md border p-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <Badge color={statusColor(rev.status)}>{rev.status}</Badge>
                      <Text size="small" weight="plus">{rev.discrepancy_key}</Text>
                    </div>
                    {canAdjust && (rev.status === "open" || rev.status === "insufficient_balance") && (
                      <Button
                        size="small"
                        variant="secondary"
                        onClick={() => {
                          setSelectedReviewId(rev.id)
                          if (rev.decision_type === "debit") {
                            setDecisionType("debit")
                            setAmountInput(rev.approved_amount ? String(rev.approved_amount) : "")
                          }
                        }}
                      >
                        Resolve Review
                      </Button>
                    )}
                  </div>
                  {rev.summary && <Text size="xsmall" className="mt-1 text-ui-fg-subtle">{rev.summary}</Text>}
                  {rev.decision_id && (
                    <Text size="xsmall" className="mt-1 text-ui-fg-muted">
                      Decision {rev.decision_id} · {rev.decision_type} ·{" "}
                      {rev.approved_amount ? `${rev.approved_amount.toLocaleString("en-US")} IRR` : "No adjustment"} ·{" "}
                      Ledger tx: {rev.store_credit_transaction_id ?? "Pending"}
                    </Text>
                  )}
                </div>
              ))}
            </div>
          )}

          {canAdjust && !selectedTopUp.reviews.some((r) => r.status === "open" || r.status === "insufficient_balance") && (
            <div className="border-ui-border-base space-y-3 rounded-md border p-4">
              <Heading level="h3">Open Manual Discrepancy Review</Heading>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <Label>Discrepancy key</Label>
                  <Input
                    size="small"
                    placeholder="e.g. bank_settlement_mismatch_01"
                    value={openKeyInput}
                    onChange={(e) => setOpenKeyInput(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Summary</Label>
                  <Input
                    size="small"
                    placeholder="Reason for opening review"
                    value={openSummaryInput}
                    onChange={(e) => setOpenSummaryInput(e.target.value)}
                  />
                </div>
              </div>
              <Button
                size="small"
                disabled={!openKeyInput.trim() || openMutation.isPending}
                onClick={() =>
                  openMutation.mutate({
                    topUpId: selectedTopUp.id,
                    key: openKeyInput.trim(),
                    summary: openSummaryInput.trim(),
                  })
                }
              >
                Open Discrepancy Review
              </Button>
            </div>
          )}

          {canAdjust && activeReview && (activeReview.status === "open" || activeReview.status === "insufficient_balance") && (
            <div className="border-ui-border-base space-y-3 rounded-md border p-4">
              <Heading level="h3">Resolve Review · {activeReview.id}</Heading>
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                <div>
                  <Label>Decision</Label>
                  <Select
                    value={decisionType}
                    onValueChange={(value) => setDecisionType(value as "no_adjustment" | "credit" | "debit")}
                  >
                    <Select.Trigger>
                      <Select.Value />
                    </Select.Trigger>
                    <Select.Content>
                      <Select.Item value="no_adjustment">Close without adjustment</Select.Item>
                      <Select.Item value="credit">Credit wallet (IRR)</Select.Item>
                      <Select.Item value="debit">Debit wallet (IRR)</Select.Item>
                    </Select.Content>
                  </Select>
                </div>
                {decisionType !== "no_adjustment" && (
                  <div>
                    <Label>Amount (integer Rial)</Label>
                    <Input
                      size="small"
                      placeholder="e.g. 50000"
                      value={amountInput}
                      onChange={(e) => setAmountInput(e.target.value)}
                    />
                  </div>
                )}
                <div>
                  <Label>Evidence reference</Label>
                  <Input
                    size="small"
                    placeholder="Ticket or bank reference"
                    value={evidenceInput}
                    onChange={(e) => setEvidenceInput(e.target.value)}
                  />
                </div>
                <div>
                  <Label>Reason</Label>
                  <Input
                    size="small"
                    placeholder="Audited justification"
                    value={reasonInput}
                    onChange={(e) => setReasonInput(e.target.value)}
                  />
                </div>
              </div>
              <Button
                size="small"
                disabled={resolveMutation.isPending}
                onClick={() =>
                  resolveMutation.mutate({
                    topUpId: selectedTopUp.id,
                    reviewId: activeReview.id,
                    decision_type: decisionType,
                    amount: decisionType === "no_adjustment" ? undefined : Number(amountInput),
                    reason: reasonInput.trim(),
                    evidence_reference: evidenceInput.trim(),
                  })
                }
              >
                Submit Decision
              </Button>
            </div>
          )}
        </div>
      )}
    </Container>
  )
}

export const config = defineRouteConfig({
  label: "Wallet Top-ups",
})
