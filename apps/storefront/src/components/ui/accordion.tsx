"use client"

import * as AccordionPrimitive from "@radix-ui/react-accordion"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"

export const Accordion = AccordionPrimitive.Root
export const AccordionItem = AccordionPrimitive.Item

type AccordionTriggerElement = ComponentRef<
  typeof AccordionPrimitive.Trigger
>
type AccordionTriggerProps = ComponentPropsWithoutRef<
  typeof AccordionPrimitive.Trigger
> & {
  ref?: Ref<AccordionTriggerElement>
}

export function AccordionTrigger({
  className,
  children,
  ref,
  ...props
}: AccordionTriggerProps) {
  return (
    <AccordionPrimitive.Header>
      <AccordionPrimitive.Trigger
        ref={ref}
        className={cn(
          "flex w-full items-center justify-between py-4 text-left text-sm font-bold text-slate-900 transition hover:text-emerald-700 [&[data-state=open]>span]:rotate-180",
          className,
        )}
        {...props}
      >
        {children}
        <span className="transition-transform">⌄</span>
      </AccordionPrimitive.Trigger>
    </AccordionPrimitive.Header>
  )
}
AccordionTrigger.displayName = AccordionPrimitive.Trigger.displayName

type AccordionContentElement = ComponentRef<
  typeof AccordionPrimitive.Content
>
type AccordionContentProps = ComponentPropsWithoutRef<
  typeof AccordionPrimitive.Content
> & {
  ref?: Ref<AccordionContentElement>
}

export function AccordionContent({
  className,
  children,
  ref,
  ...props
}: AccordionContentProps) {
  return (
    <AccordionPrimitive.Content
      ref={ref}
      className="overflow-hidden text-sm text-slate-600 data-[state=closed]:animate-accordion-close data-[state=open]:animate-accordion-open"
      {...props}
    >
      <div className={cn("pb-4", className)}>{children}</div>
    </AccordionPrimitive.Content>
  )
}
AccordionContent.displayName = AccordionPrimitive.Content.displayName
