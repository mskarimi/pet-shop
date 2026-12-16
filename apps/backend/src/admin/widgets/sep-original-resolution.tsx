import { useState } from "react"
import { Alert, Button, Container, Heading, Input, Label, Text } from "@medusajs/ui"
import { useQuery } from "@tanstack/react-query"
import {
  evaluateSepResolutionControls,
  type SepResolutionGrantState,
} from "../../modules/payment-sep/resolution-controls"

type ResolutionEligibility = SepResolutionGrantState & {
  latest_evidence?: {
    call_id: string
    operation: string
    completed_at: string | null
    outcome: string | null
    state: number | null
    source: string | null
  } | null
}

export function SepOriginalResolution({
  endpoint,
  onResolved,
  showUnauthorizedMessage = false,
}: {
  endpoint: string
  onResolved: () => void
  showUnauthorizedMessage?: boolean
}) {
  const grant = useQuery({
    queryKey: ["sep-original-resolution", endpoint],
    queryFn: async () => {
      const response = await fetch(endpoint, { cache: "no-store" })
      if (!response.ok) return null
      return await response.json() as ResolutionEligibility
    },
  })
  const [evidenceId, setEvidenceId] = useState("")
  const [reason, setReason] = useState("")
  const [pending, setPending] = useState(false)
  const [message, setMessage] = useState<{ text: string; error: boolean }>()
  const [decision, setDecision] = useState<{ id: string; fingerprint: string }>()

  if (showUnauthorizedMessage && grant.data?.has_resolution_permission === false) {
    return (
      <Container className="flex flex-col gap-3">
        <Heading level="h2">Original payment resolution</Heading>
        <Alert variant="warning">
          {grant.data.access_message || "Wallet top-up original resolution permission is required to recheck the gateway or mark unpaid attempts."}
        </Alert>
      </Container>
    )
  }

  if (!grant.data?.can_resolve) return null

  const controls = evaluateSepResolutionControls(grant.data, evidenceId, reason, pending)

  async function submit(action: "recheck" | "approve" | "reject") {
    setPending(true)
    setMessage(undefined)
    try {
      const fingerprint = JSON.stringify([action, evidenceId, reason])
      const id = decision?.fingerprint === fingerprint ? decision.id : crypto.randomUUID()
      if (action !== "recheck") setDecision({ id, fingerprint })
      const response = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "recheck" ? { action } : {
          action, decision_id: id, evidence_call_id: evidenceId, reason,
        }),
      })
      if (!response.ok) {
        const error = await response.json().catch(() => null)
        throw new Error(error?.message ?? "The original payment action failed.")
      }
      if (action === "recheck") {
        const result = await response.json()
        setEvidenceId(result.evidence_call_id)
        setMessage({ text: `Inquiry outcome ${result.outcome}${result.state == null ? "" : `, state ${result.state}`}.`, error: false })
      } else {
        setMessage({ text: "Original payment decision recorded.", error: false })
      }
      await grant.refetch()
      onResolved()
    } catch (error) {
      setMessage({ text: error instanceof Error ? error.message : "The original payment action failed.", error: true })
    } finally {
      setPending(false)
    }
  }

  return (
    <Container className="flex flex-col gap-3">
      <Heading level="h2">Original payment resolution</Heading>
      <Text size="small">
        Use a fresh, correlated operator Inquiry on the original transaction.
        {grant.data.legacy ? " Legacy attempts use the same audited reject flow as Cancel attempt." : ""}
      </Text>
      {grant.data.ownership_review_required && (
        <Alert variant="warning">
          This legacy attempt requires verified ownership recovery before payment disposition.
        </Alert>
      )}
      <Label>
        Gateway evidence call ID
        <Input value={evidenceId} maxLength={128} onChange={(event) => setEvidenceId(event.target.value)} />
      </Label>
      <Label>
        Decision reason
        <Input value={reason} maxLength={500} onChange={(event) => setReason(event.target.value)} />
      </Label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={controls.recheckDisabled} onClick={() => void submit("recheck")}>
          Recheck gateway
        </Button>
        {controls.showApprove && (
          <Button type="button" disabled={controls.approveDisabled} onClick={() => void submit("approve")}>
            Approve
          </Button>
        )}
        <Button type="button" variant="danger" disabled={controls.markUnpaidDisabled} onClick={() => void submit("reject")}>
          Mark as unpaid
        </Button>
      </div>
      {message && <Alert variant={message.error ? "error" : "success"}>{message.text}</Alert>}
    </Container>
  )
}
