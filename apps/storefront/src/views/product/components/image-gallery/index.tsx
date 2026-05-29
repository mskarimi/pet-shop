"use client"

import { useState } from "react"
import { HttpTypes } from "@medusajs/types"
import { Container } from "@modules/common/components/ui"
import Image from "next/image"

import { cn } from "@lib/utils"

type ImageGalleryProps = {
  images: HttpTypes.StoreProductImage[]
  title?: string | null
}

const ImageGallery = ({ images, title }: ImageGalleryProps) => {
  const [activeIndex, setActiveIndex] = useState(0)
  const activeImage = images[activeIndex]
  const totalImages = images.length

  if (!totalImages || !activeImage?.url) {
    return null
  }

  return (
    <div className="flex flex-col gap-4 lg:flex-row-reverse lg:items-start">
      <div className="relative w-full flex-1">
        <Container className="relative aspect-square w-full overflow-hidden rounded-[2rem] border border-slate-100 bg-gradient-to-br from-slate-50 to-emerald-50 p-0 shadow-sm">
          <Image
            src={activeImage.url}
            priority
            className="object-contain p-6"
            alt={title ?? `Product image ${activeIndex + 1}`}
            fill
            sizes="(max-width: 768px) 100vw, (max-width: 1200px) 55vw, 680px"
          />
        </Container>
        {totalImages > 1 && (
          <div className="absolute bottom-4 left-1/2 rounded-full bg-slate-950/80 px-4 py-1.5 text-xs font-bold text-white shadow-lg ltr:-translate-x-1/2 rtl:-translate-x-1/2">
            {activeIndex + 1} / {totalImages}
          </div>
        )}
      </div>

      {totalImages > 1 && (
        <div className="flex gap-3 overflow-x-auto pb-1 lg:w-24 lg:flex-col lg:overflow-visible lg:pb-0">
          {images.map((image, index) => {
            if (!image.url) {
              return null
            }

            return (
              <button
                key={image.id ?? image.url}
                type="button"
                className={cn(
                  "relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border bg-white transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500 lg:h-24 lg:w-24",
                  activeIndex === index
                    ? "border-emerald-500 shadow-md ring-2 ring-emerald-100"
                    : "border-slate-200 hover:border-emerald-200",
                )}
                onClick={() => setActiveIndex(index)}
                aria-label={`Show product image ${index + 1}`}
                aria-current={activeIndex === index}
              >
                <Image
                  src={image.url}
                  alt={title ?? `Product thumbnail ${index + 1}`}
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

export default ImageGallery
