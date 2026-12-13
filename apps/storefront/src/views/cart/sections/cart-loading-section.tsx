import SkeletonOrderSummary from "@modules/skeletons/components/skeleton-order-summary"
import { CartItemsSkeleton } from "../components/cart-items-skeleton"

export function CartLoadingSection() {
  return (
    <div className="pb-[calc(7rem+env(safe-area-inset-bottom))] pt-8 md:py-12">
      <div className="content-container px-3 sm:px-6">
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,1fr)_clamp(20rem,28vw,23.75rem)] lg:gap-8">
          <div className="flex min-w-0 flex-col gap-5 rounded-[2rem] bg-white p-3 sm:p-5 lg:p-6">
            <div className="flex min-w-0 flex-col gap-2">
              <div className="h-8 w-40 max-w-full animate-pulse bg-gray-200" />
              <div className="h-6 w-32 max-w-full animate-pulse bg-gray-200" />
            </div>
            <CartItemsSkeleton />
          </div>
          <SkeletonOrderSummary />
        </div>
      </div>
    </div>
  )
}
