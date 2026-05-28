"use client"

import { useCallback, useState } from "react"

export function useHomeSlider(length: number) {
  const [active, setActive] = useState(0)
  const next = useCallback(
    () => setActive((current) => (current + 1) % length),
    [length],
  )
  const previous = useCallback(
    () => setActive((current) => (current - 1 + length) % length),
    [length],
  )

  return { active, setActive, next, previous }
}
