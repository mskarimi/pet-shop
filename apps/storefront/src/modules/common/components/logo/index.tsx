import Image from "next/image"

import { cn } from "@lib/utils"

type BrandLogoProps = {
  label: string
  className?: string
  sizes?: string
  variant?: "default" | "minimal"
}

export default function BrandLogo({
  className,
  label,
  sizes = "(min-width: 768px) 120px, 104px",
  variant = "default",
}: BrandLogoProps) {
  const image =
    variant === "minimal"
      ? {
          src: "/images/brand/minimal-logo-header-card.png",
          width: 720,
          height: 480,
        }
      : {
          src: "/images/brand/logo.png",
          width: 3466,
          height: 2003,
        }

  return (
    <Image
      src={image.src}
      alt={label}
      width={image.width}
      height={image.height}
      sizes={sizes}
      className={cn("h-auto w-[104px] shrink-0 md:w-[120px]", className)}
    />
  )
}
