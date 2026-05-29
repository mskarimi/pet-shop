"use client"

import type { ReactNode } from "react"
import { Children, useCallback, useEffect, useMemo, useState } from "react"
import useEmblaCarousel from "embla-carousel-react"
import { cn } from "@lib/utils"
import { ArrowLeft, ArrowRight } from "@medusajs/icons"

export type SliderProps = {
  items?: ReactNode[]
  slides?: ReactNode[]
  children?: ReactNode
  options?: Parameters<typeof useEmblaCarousel>[0]
  className?: string
  viewportClassName?: string
  containerClassName?: string
  slideClassName?: string
  controls?: boolean
  dots?: boolean
  ariaLabel?: string
  previousLabel?: string
  nextLabel?: string
  selectedIndex?: number
  onSelectedIndexChange?: (index: number) => void
}

export function Slider({
  items,
  slides,
  children,
  options,
  className,
  viewportClassName,
  containerClassName,
  slideClassName,
  controls = true,
  dots = true,
  ariaLabel = "Carousel",
  previousLabel = "Previous slide",
  nextLabel = "Next slide",
  selectedIndex: selectedIndexProp,
  onSelectedIndexChange,
}: SliderProps) {
  const carouselItems = useMemo(() => {
    if (items) {
      return items
    }

    if (slides) {
      return slides
    }

    return Children.toArray(children)
  }, [children, items, slides])

  const [emblaRef, emblaApi] = useEmblaCarousel({
    align: "start",
    containScroll: "trimSnaps",
    direction: "rtl",
    ...options,
  })
  const [selectedIndex, setSelectedIndex] = useState(0)
  const [scrollSnaps, setScrollSnaps] = useState<number[]>([])
  const [canScrollPrevious, setCanScrollPrevious] = useState(false)
  const [canScrollNext, setCanScrollNext] = useState(false)

  const updateCarouselState = useCallback(() => {
    if (!emblaApi) {
      return
    }

    const nextSelectedIndex = emblaApi.selectedScrollSnap()

    setScrollSnaps(emblaApi.scrollSnapList())
    setSelectedIndex(nextSelectedIndex)
    setCanScrollPrevious(emblaApi.canScrollPrev())
    setCanScrollNext(emblaApi.canScrollNext())
    onSelectedIndexChange?.(nextSelectedIndex)
  }, [emblaApi, onSelectedIndexChange])

  const scrollPrevious = useCallback(() => {
    emblaApi?.scrollPrev()
  }, [emblaApi])

  const scrollNext = useCallback(() => {
    emblaApi?.scrollNext()
  }, [emblaApi])

  const scrollTo = useCallback(
    (index: number) => {
      emblaApi?.scrollTo(index)
    },
    [emblaApi],
  )

  useEffect(() => {
    if (!emblaApi) {
      return
    }

    updateCarouselState()

    emblaApi
      .on("init", updateCarouselState)
      .on("reInit", updateCarouselState)
      .on("select", updateCarouselState)

    return () => {
      emblaApi
        .off("init", updateCarouselState)
        .off("reInit", updateCarouselState)
        .off("select", updateCarouselState)
    }
  }, [emblaApi, updateCarouselState])

  useEffect(() => {
    if (!emblaApi || selectedIndexProp === undefined) {
      return
    }

    emblaApi.scrollTo(selectedIndexProp)
  }, [emblaApi, selectedIndexProp])

  if (!carouselItems.length) {
    return null
  }

  const hasMultipleSnaps = scrollSnaps.length > 1
  const showControls = controls && hasMultipleSnaps
  const showDots = dots && hasMultipleSnaps

  return (
    <section
      className={cn("relative", className)}
      aria-roledescription="carousel"
      aria-label={ariaLabel}
    >
      <div ref={emblaRef} className={cn("overflow-hidden", viewportClassName)}>
        <div
          className={cn(
            "flex touch-pan-y will-change-transform",
            containerClassName,
          )}
        >
          {carouselItems.map((item, index) => (
            <div
              key={index}
              className={cn("min-w-0 flex-[0_0_100%]", slideClassName)}
              role="group"
              aria-roledescription="slide"
              aria-label={`${index + 1} of ${carouselItems.length}`}
            >
              {item}
            </div>
          ))}
        </div>
      </div>

      {showControls && (
        <div className="pointer-events-none absolute inset-y-0 left-0 right-0 hidden items-center justify-between px-4 small:flex">
          <CarouselButton
            label={previousLabel}
            onClick={scrollPrevious}
            disabled={!canScrollPrevious}
          >
            <ArrowRight className="size-6" />
          </CarouselButton>
          <CarouselButton
            label={nextLabel}
            onClick={scrollNext}
            disabled={!canScrollNext}
          >
            <ArrowLeft className="size-6" />
          </CarouselButton>
        </div>
      )}

      {showDots && (
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-2">
          {scrollSnaps.map((_, index) => (
            <button
              key={index}
              type="button"
              className={cn(
                "h-2.5 rounded-full bg-white/50 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-slate-900",
                selectedIndex === index ? "w-8 bg-white" : "w-2.5",
              )}
              onClick={() => scrollTo(index)}
              aria-label={`Go to slide ${index + 1}`}
              aria-current={selectedIndex === index ? "true" : undefined}
            />
          ))}
        </div>
      )}
    </section>
  )
}

function CarouselButton({
  children,
  disabled,
  label,
  onClick,
}: {
  children: ReactNode
  disabled: boolean
  label: string
  onClick: () => void
}) {
  return (
    <button
      type="button"
      className="pointer-events-auto grid h-11 w-11 place-items-center rounded-full bg-white/90 text-xl font-black text-slate-900 shadow-lg ring-1 ring-slate-900/10 transition hover:bg-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-600 focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-40"
      onClick={onClick}
      disabled={disabled}
      aria-label={label}
    >
      {children}
    </button>
  )
}
