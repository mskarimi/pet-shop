"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"

export const Drawer = DialogPrimitive.Root
export const DrawerTrigger = DialogPrimitive.Trigger
export const DrawerClose = DialogPrimitive.Close
export const DrawerTitle = DialogPrimitive.Title
export const DrawerDescription = DialogPrimitive.Description

type DrawerContentElement = ComponentRef<typeof DialogPrimitive.Content>
type DrawerContentProps = ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> & {
  ref?: Ref<DrawerContentElement>
}

export function DrawerContent({
  className,
  children,
  ref,
  ...props
}: DrawerContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 max-h-[88vh] rounded-t-[2rem] bg-white p-6 shadow-2xl outline-none data-[state=open]:animate-slide-in small:inset-y-0 small:left-auto small:right-0 small:max-h-none small:w-[420px] small:rounded-l-[2rem] small:rounded-tr-none",
          className,
        )}
        {...props}
      >
        <div className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-slate-200 small:hidden" />
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
DrawerContent.displayName = DialogPrimitive.Content.displayName
