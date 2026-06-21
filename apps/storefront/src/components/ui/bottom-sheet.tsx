"use client"

import * as DialogPrimitive from "@radix-ui/react-dialog"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"
import {
  Drawer,
  DrawerClose,
  DrawerDescription,
  DrawerTitle,
  DrawerTrigger,
} from "./drawer"

export const BottomSheet = Drawer
export const BottomSheetTrigger = DrawerTrigger
export const BottomSheetClose = DrawerClose
export const BottomSheetTitle = DrawerTitle
export const BottomSheetDescription = DrawerDescription

type BottomSheetContentElement = ComponentRef<typeof DialogPrimitive.Content>
type BottomSheetContentProps = ComponentPropsWithoutRef<
  typeof DialogPrimitive.Content
> & {
  ref?: Ref<BottomSheetContentElement>
}

export function BottomSheetContent({
  className,
  children,
  ref,
  ...props
}: BottomSheetContentProps) {
  return (
    <DialogPrimitive.Portal>
      <DialogPrimitive.Overlay className="fixed inset-0 z-50 bg-slate-950/50 backdrop-blur-sm data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0" />
      <DialogPrimitive.Content
        ref={ref}
        className={cn(
          "fixed inset-x-0 bottom-0 z-50 max-h-[88vh] overflow-y-auto rounded-t-3xl bg-white p-6 shadow-2xl outline-none data-[state=closed]:animate-bottom-sheet-leave data-[state=open]:animate-bottom-sheet-enter",
          className,
        )}
        {...props}
      >
        <div className="mx-auto mb-5 h-1.5 w-12 rounded-full bg-slate-200" />
        {children}
      </DialogPrimitive.Content>
    </DialogPrimitive.Portal>
  )
}
BottomSheetContent.displayName = DialogPrimitive.Content.displayName
