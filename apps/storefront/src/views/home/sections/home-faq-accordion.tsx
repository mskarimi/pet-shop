"use client"

import * as AccordionPrimitive from "@radix-ui/react-accordion"
import { Plus, XMark } from "@medusajs/icons"
import { EditorialMarkdown } from "@components/editorial-markdown"

export type FaqItem = {
  id: string
  question: string
  answer: string
}

export function HomeFaqAccordion({ items }: { items: FaqItem[] }) {
  return (
    <AccordionPrimitive.Root
      type="single"
      collapsible
      defaultValue={items[0]?.id}
      className="grid gap-3"
    >
      {items.map((item) => (
        <AccordionPrimitive.Item
          key={item.id}
          value={item.id}
          className="overflow-hidden rounded-large border border-border bg-card transition-colors data-[state=open]:border-primary/40 motion-reduce:transition-none"
        >
          <AccordionPrimitive.Header>
            <AccordionPrimitive.Trigger className="group flex min-h-16 w-full items-center justify-between gap-4 px-5 py-4 text-start text-base-semi text-foreground outline-none transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring motion-reduce:transition-none small:px-6">
              <span className="min-w-0">{item.question}</span>
              <span
                aria-hidden="true"
                className="flex size-7 shrink-0 items-center justify-center rounded-full border border-border text-primary"
              >
                <Plus
                  aria-hidden="true"
                  className="size-4 group-data-[state=open]:hidden"
                />
                <XMark
                  aria-hidden="true"
                  className="hidden size-4 group-data-[state=open]:block"
                />
              </span>
            </AccordionPrimitive.Trigger>
          </AccordionPrimitive.Header>
          <AccordionPrimitive.Content
            forceMount
            className="overflow-hidden data-[state=closed]:hidden"
          >
            <EditorialMarkdown
              source={item.answer}
              className="border-t border-border bg-muted/60 px-5 py-4 text-base-regular text-muted-foreground small:px-6"
            />
          </AccordionPrimitive.Content>
        </AccordionPrimitive.Item>
      ))}
    </AccordionPrimitive.Root>
  )
}
