"use client"

import { ReactNode, useState } from "react"
import { cn } from "@lib/utils"

export type SliderProps = {
  slides: ReactNode[]
  className?: string
}

export function Slider({ slides, className }: SliderProps) {
  const [active, setActive] = useState(0)

  return (
    <div className={cn("relative overflow-hidden", className)}>
      <div
        className="flex transition-transform duration-500 ease-out"
        style={{ transform: `translateX(-${active * 100}%)` }}
      >
        {slides.map((slide, index) => (
          <div key={index} className="min-w-full">
            {slide}
          </div>
        ))}
      </div>
      {slides.length > 1 && (
        <div className="absolute bottom-5 left-1/2 flex -translate-x-1/2 gap-2">
          {slides.map((_, index) => (
            <button
              key={index}
              type="button"
              className={cn(
                "h-2.5 rounded-full transition-all",
                active === index ? "w-8 bg-white" : "w-2.5 bg-white/50",
              )}
              onClick={() => setActive(index)}
              aria-label={`Show slide ${index + 1}`}
            />
          ))}
        </div>
      )}
    </div>
  )
}
