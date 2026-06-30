"use client"

import * as PopoverPrimitive from "@radix-ui/react-popover"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"

export const Popover = PopoverPrimitive.Root
export const PopoverTrigger = PopoverPrimitive.Trigger
export const PopoverAnchor = PopoverPrimitive.Anchor
export const PopoverClose = PopoverPrimitive.Close

type PopoverContentElement = ComponentRef<typeof PopoverPrimitive.Content>
type PopoverContentProps = ComponentPropsWithoutRef<
  typeof PopoverPrimitive.Content
> & {
  ref?: Ref<PopoverContentElement>
  portalled?: boolean
}

export function PopoverContent({
  className,
  align = "center",
  sideOffset = 8,
  collisionPadding = 16,
  portalled = true,
  ref,
  ...props
}: PopoverContentProps) {
  const content = (
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      collisionPadding={collisionPadding}
      className={cn(
        "z-50 w-72 max-w-[calc(100vw-2rem)] origin-[var(--radix-popover-content-transform-origin)] rounded-3xl border border-slate-100 bg-white p-4 text-slate-950 shadow-2xl outline-none data-[state=open]:animate-in data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2",
        className,
      )}
      {...props}
    />
  )

  return portalled ? (
    <PopoverPrimitive.Portal>{content}</PopoverPrimitive.Portal>
  ) : (
    content
  )
}
PopoverContent.displayName = PopoverPrimitive.Content.displayName
