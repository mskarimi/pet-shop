"use client"

import { Button } from "@components/ui"

type AddressSubmitButtonProps = {
  idleLabel: string
  pendingLabel: string
  pending: boolean
}

export function AddressSubmitButton({
  idleLabel,
  pendingLabel,
  pending,
}: AddressSubmitButtonProps) {
  return (
    <Button
      type="submit"
      size="lg"
      disabled={pending}
      className="w-full small:w-auto"
    >
      {pending ? pendingLabel : idleLabel}
    </Button>
  )
}
