import type { AccountOrder } from "../../types"

export type OrderDetailsDialogProps = {
  order: AccountOrder | null
  open: boolean
  onOpenChange: (open: boolean) => void
}

export type DetailRowProps = {
  label: string
  value?: string | null
  emphasized?: boolean
  negative?: boolean
}
