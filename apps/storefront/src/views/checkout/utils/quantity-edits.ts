export type QuantityDrafts = Record<string, { quantity: number }>

export async function saveCheckoutQuantityEdits({
  getDrafts,
  isCurrent,
  canSaveLine = () => true,
  save,
  setDrafts,
  refreshQuote,
}: {
  getDrafts: () => QuantityDrafts
  isCurrent: () => boolean
  canSaveLine?: (lineId: string) => boolean
  save: (lineId: string, quantity: number) => Promise<void>
  setDrafts: (drafts: QuantityDrafts) => void
  refreshQuote: () => Promise<void>
}): Promise<"failed" | void> {
  // Each edit has its own identity, even when a later edit requests the same quantity.
  const drafts = getDrafts()
  for (const [lineId, draft] of Object.entries(drafts)) {
    if (!isCurrent()) return
    if (!canSaveLine(lineId) || getDrafts()[lineId] !== draft) continue

    try {
      await save(lineId, draft.quantity)
    } catch {
      if (!isCurrent()) return
      if (canSaveLine(lineId) && getDrafts()[lineId] === draft) return "failed"
      continue
    }

    if (!isCurrent()) return
    if (canSaveLine(lineId) && getDrafts()[lineId] === draft) {
      const remaining = { ...getDrafts() }
      delete remaining[lineId]
      setDrafts(remaining)
    }
  }

  if (isCurrent() && !Object.keys(getDrafts()).length) {
    await refreshQuote()
  }
}
