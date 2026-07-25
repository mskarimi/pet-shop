"use client"

import { Children } from "react"
import type { ReactNode } from "react"
import { cn } from "@lib/utils"
import { Slider } from "./slider"

export type ProductCarouselProps = {
  children: ReactNode
  className?: string
  viewportClassName?: string
}

export function ProductCarousel({ children, className, viewportClassName }: ProductCarouselProps) {
  return (
    <Slider
      items={Children.toArray(children)}
      options={{ dragFree: true }}
      className={cn("-mx-4 px-4 pb-4 small:mx-0 small:px-0", className)}
      viewportClassName={cn("overflow-hidden", viewportClassName)}
      containerClassName="gap-4"
      slideClassName="flex-[0_0_220px] small:flex-[0_0_250px] medium:flex-[0_0_280px]"
      controls
      dots={false}
      ariaLabel="Product carousel"
    />
  )
}
