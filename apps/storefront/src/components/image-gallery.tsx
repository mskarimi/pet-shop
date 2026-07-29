"use client"

import { useCallback, useEffect, useMemo, useState } from "react"
import type { KeyboardEvent, ReactNode } from "react"
import Image from "next/image"

import { cn } from "@lib/utils"
import { normalizeCommerceMediaUrl } from "@lib/media/public-url"
import { Container } from "@modules/common/components/ui"

import { Slider } from "./ui/slider"

export type ImageGalleryImage = {
  id?: string
  src: string
  alt?: string
}

export type ImageGalleryProps = {
  images: readonly ImageGalleryImage[]
  title?: string | null
  ariaLabel?: string
  className?: string
  priority?: boolean
}

export function ImageGallery({
  images,
  title,
  ariaLabel,
  className,
  priority = true,
}: ImageGalleryProps) {
  const galleryImages = useMemo(
    () =>
      images.flatMap((image) => {
        const src = normalizeCommerceMediaUrl(image.src)
        return src ? [{ ...image, src }] : []
      }),
    [images],
  )
  const [activeIndex, setActiveIndex] = useState(0)
  const totalImages = galleryImages.length

  useEffect(() => {
    if (activeIndex >= totalImages) {
      setActiveIndex(Math.max(totalImages - 1, 0))
    }
  }, [activeIndex, totalImages])

  const getImageAlt = useCallback(
    (index: number, fallback: string) => {
      const imageAlt = galleryImages[index]?.alt?.trim()

      if (imageAlt) {
        return imageAlt
      }

      return title ? `${title} ${fallback}` : fallback
    },
    [galleryImages, title],
  )

  const moveToImage = useCallback(
    (index: number) => {
      if (index < 0 || index >= totalImages) {
        return
      }

      setActiveIndex(index)
    },
    [totalImages],
  )

  const handleThumbnailKeyDown = useCallback(
    (event: KeyboardEvent<HTMLDivElement>) => {
      const isRtl = document.documentElement.dir === "rtl"
      const previousKey = isRtl ? "ArrowRight" : "ArrowLeft"
      const nextKey = isRtl ? "ArrowLeft" : "ArrowRight"

      if (event.key === previousKey || event.key === "ArrowUp") {
        event.preventDefault()
        moveToImage(Math.max(activeIndex - 1, 0))
      }

      if (event.key === nextKey || event.key === "ArrowDown") {
        event.preventDefault()
        moveToImage(Math.min(activeIndex + 1, totalImages - 1))
      }

      if (event.key === "Home") {
        event.preventDefault()
        moveToImage(0)
      }

      if (event.key === "End") {
        event.preventDefault()
        moveToImage(totalImages - 1)
      }
    },
    [activeIndex, moveToImage, totalImages],
  )

  if (!totalImages) {
    return null
  }

  const slides: ReactNode[] = galleryImages.map((image, index) => (
    <Container
      key={image.id ?? image.src}
      className="relative aspect-square w-full overflow-hidden bg-white p-0"
    >
      <Image
        src={image.src}
        priority={priority && index === 0}
        className="object-contain p-5 md:p-6"
        alt={getImageAlt(index, `Product image ${index + 1}`)}
        fill
        sizes="(max-width: 768px) 100vw, (max-width: 1200px) 52vw, 600px"
      />
    </Container>
  ))

  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="relative w-full">
        <Slider
          items={slides}
          controls={totalImages > 1}
          dots={false}
          selectedIndex={activeIndex}
          onSelectedIndexChange={setActiveIndex}
          ariaLabel={ariaLabel ?? title ?? "Image gallery"}
          previousLabel="Previous image"
          nextLabel="Next image"
          viewportClassName="rounded-[1.75rem] border border-slate-200"
        />

        {totalImages > 1 && (
          <div
            className="absolute bottom-4 left-1/2 rounded-full bg-white/90 px-4 py-1.5 text-xs font-bold text-slate-800 shadow-lg ring-1 ring-slate-900/10 backdrop-blur ltr:-translate-x-1/2 rtl:-translate-x-1/2"
            aria-live="polite"
            aria-atomic="true"
          >
            {activeIndex + 1} / {totalImages}
          </div>
        )}
      </div>

      {totalImages > 1 && (
        <div
          className="flex gap-3 overflow-x-auto px-1 pb-1 pt-0.5"
          role="listbox"
          aria-label="Choose product image"
          aria-orientation="horizontal"
          onKeyDown={handleThumbnailKeyDown}
        >
          {galleryImages.map((image, index) => {
            const isActive = activeIndex === index

            return (
              <button
                key={image.id ?? image.src}
                type="button"
                className={cn(
                  "relative h-[4.5rem] w-[4.5rem] shrink-0 overflow-hidden rounded-2xl border bg-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 md:h-20 md:w-20 lg:h-[5.5rem] lg:w-[5.5rem]",
                  isActive
                    ? "border-emerald-500 shadow-md ring-2 ring-emerald-100"
                    : "border-slate-200 hover:border-emerald-200",
                )}
                onClick={() => moveToImage(index)}
                aria-label={`Show image ${index + 1} of ${totalImages}`}
                aria-selected={isActive}
                role="option"
              >
                <Image
                  src={image.src}
                  alt={getImageAlt(index, `Product thumbnail ${index + 1}`)}
                  fill
                  sizes="96px"
                  className="object-contain p-2"
                />
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
