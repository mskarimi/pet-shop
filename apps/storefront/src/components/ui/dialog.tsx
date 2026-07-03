"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"
import { XMark } from "@medusajs/icons"

export const Dialog = DialogPrimitive.Root
export const DialogTrigger = DialogPrimitive.Trigger
export const DialogClose = DialogPrimitive.Close
export const DialogTitle = DialogPrimitive.Title
export const DialogDescription = DialogPrimitive.Description

type DialogContentElement = ComponentRef<typeof DialogPrimitive.Content>
type DialogContentProps = ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> & {
  ref?: Ref<DialogContentElement>
}

export function DialogContent({
  className,
  children,
  ref,
  ...props
}: DialogContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed top-0 left-0 right-0 bottom-0 z-50 bg-slate-950/50 backdrop-blur-sm data-[state=open]:animate-fade-in-top data-[state=closed]:animate-out" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed inset-0 z-50 m-auto h-fit w-[calc(100%-2rem)] max-w-lg rounded-3xl bg-white p-6 shadow-2xl outline-none data-[state=open]:animate-enter data-[state=closed]:animate-leave",
          className,
        )}
        {...props}
      >
        {children}
        <DialogPrimitive.Close
          className="absolute flex items-center justify-center size-6 left-4 top-4 rounded-full text-slate-500 transition hover:bg-slate-100 hover:text-slate-900"
          aria-label="Close"
        >
          <XMark className="size-4" />
        </DialogPrimitive.Close>
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
DialogContent.displayName = DialogPrimitive.Content.displayName
