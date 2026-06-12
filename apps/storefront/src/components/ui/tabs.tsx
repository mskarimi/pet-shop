"use client"

import * as TabsPrimitive from "@radix-ui/react-tabs"
import type { ComponentPropsWithoutRef, ComponentRef, Ref } from "react"
import { cn } from "@lib/utils"

export const Tabs = TabsPrimitive.Root

type TabsListElement = ComponentRef<typeof TabsPrimitive.List>
type TabsListProps = ComponentPropsWithoutRef<typeof TabsPrimitive.List> & {
  ref?: Ref<TabsListElement>
}

export function TabsList({ className, ref, ...props }: TabsListProps) {
  return (
    <TabsPrimitive.List
      ref={ref}
      className={cn("inline-flex rounded-full bg-slate-100 p-1", className)}
      {...props}
    />
  )
}
TabsList.displayName = TabsPrimitive.List.displayName

type TabsTriggerElement = ComponentRef<typeof TabsPrimitive.Trigger>
type TabsTriggerProps = ComponentPropsWithoutRef<
  typeof TabsPrimitive.Trigger
> & {
  ref?: Ref<TabsTriggerElement>
}

export function TabsTrigger({
  className,
  ref,
  ...props
}: TabsTriggerProps) {
  return (
    <TabsPrimitive.Trigger
      ref={ref}
      className={cn(
        "rounded-full px-4 py-2 text-sm font-bold text-slate-600 transition data-[state=active]:bg-white data-[state=active]:text-emerald-700 data-[state=active]:shadow-sm",
        className,
      )}
      {...props}
    />
  )
}
TabsTrigger.displayName = TabsPrimitive.Trigger.displayName

export const TabsContent = TabsPrimitive.Content
