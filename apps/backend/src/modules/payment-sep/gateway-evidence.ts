// The current observation stays queryable. Keep the bounded history so a
// follow-up discrepancy cannot overwrite the evidence that applied a payment.
export function recordSepGatewayEvidence(
  previous: Record<string, unknown> | null,
  observation: Record<string, unknown>,
) {
  const history: unknown[] = Array.isArray(previous?.history) ? previous.history : []
  return { ...observation, history: [...history, observation].slice(-100) }
}
