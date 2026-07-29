import Image from "next/image"
import Link from "next/link"
import { HttpTypes } from "@medusajs/types"
import { getProductPrice } from "@lib/util/get-product-price"
import { cn } from "@lib/utils"
import { normalizeCommerceMediaUrl } from "@lib/media/public-url"
import { Badge } from "./badge"
import { Button } from "./button"
import { Price } from "./price"

export type ProductCardProps = {
  product: HttpTypes.StoreProduct
  href: string
  className?: string
  badge?: string
}

export function ProductCard({
  product,
  href,
  className,
  badge,
}: ProductCardProps) {
  const { cheapestPrice } = getProductPrice({ product })
  const price = cheapestPrice?.calculated_price ?? "Contact us"
  const originalPrice =
    cheapestPrice?.price_type === "sale"
      ? cheapestPrice.original_price
      : undefined
  const rating = 4.6 + ((product.title?.length ?? 0) % 4) / 10
  const thumbnail = normalizeCommerceMediaUrl(product.thumbnail)

  return (
    <article
      className={cn(
        "group flex h-full flex-col overflow-hidden rounded-[1.75rem] border border-slate-100 bg-white shadow-sm transition hover:-translate-y-1 hover:shadow-xl",
        className,
      )}
    >
      <Link
        href={href}
        className="relative block overflow-hidden bg-gradient-to-br from-slate-50 to-emerald-50 p-5"
      >
        <div className="absolute left-4 top-4 z-10 flex gap-2">
          {(badge || originalPrice) && (
            <Badge variant="rose">{badge ?? "Sale"}</Badge>
          )}
        </div>
        <div className="relative aspect-square">
          {thumbnail ? (
            <Image
              src={thumbnail}
              alt={product.title ?? "Product image"}
              fill
              sizes="(max-width: 768px) 50vw, 25vw"
              className="object-contain transition duration-500 group-hover:scale-105"
            />
          ) : (
            <div className="flex h-full items-center justify-center rounded-3xl bg-white/70 text-6xl">
              🐾
            </div>
          )}
        </div>
      </Link>
      <div className="flex flex-1 flex-col p-5">
        <div
          className="mb-2 flex items-center gap-1 text-xs font-bold text-amber-500"
          aria-label={`${rating.toFixed(1)} out of 5 stars`}
        >
          ★★★★★ <span className="ml-1 text-slate-400">{rating.toFixed(1)}</span>
        </div>
        <Link
          href={href}
          className="line-clamp-2 min-h-11 text-sm font-bold leading-5 text-slate-900 transition hover:text-emerald-700"
        >
          {product.title}
        </Link>
        <div className="mt-auto pt-4">
          <Price price={price} originalPrice={originalPrice} />
          <Button type="button" className="mt-4 w-full" size="sm">
            Add to cart
          </Button>
        </div>
      </div>
    </article>
  )
}
