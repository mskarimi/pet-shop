import { Metadata } from "next"
import { notFound } from "next/navigation"
import { dehydrate, HydrationBoundary } from "@tanstack/react-query"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { listCategories } from "@lib/data/categories"
import { listProducts } from "@lib/data/products"
import { createQueryClient } from "@lib/react-query"
import { queryKeys } from "@queries/keys"
import { getIranRegion } from "@lib/data/regions"
import { t } from "@lib/i18n"
import Product from "@views/product"

export const dynamic = "force-dynamic"

type Props = {
  params: Promise<{ handle: string }>
}

export async function generateStaticParams() {
  try {
    const { response } = await listProducts({
      countryCode: IRAN_COUNTRY_CODE,
      queryParams: { limit: 100, fields: "handle" },
    })

    return response.products
      .map((product) => ({ handle: product.handle }))
      .filter((param) => param.handle)
  } catch (error) {
    console.error(
      `Failed to generate static paths for product pages: ${
        error instanceof Error ? error.message : "Unknown error"
      }.`,
    )
    return []
  }
}

export async function generateMetadata(props: Props): Promise<Metadata> {
  const params = await props.params
  const { handle } = params
  const region = await getIranRegion()

  if (!region) {
    notFound()
  }

  const product = await listProducts({
    countryCode: IRAN_COUNTRY_CODE,
    queryParams: { handle },
  }).then(({ response }) => response.products[0])

  if (!product) {
    notFound()
  }

  return {
    title: t("metadata.product.title", { title: product.title }),
    description: product.title,
    openGraph: {
      title: t("metadata.product.title", { title: product.title }),
      description: product.title,
      images: product.thumbnail ? [product.thumbnail] : [],
    },
  }
}

export default async function ProductPage(props: Props) {
  const params = await props.params
  const region = await getIranRegion()
  if (!region) {
    notFound()
  }

  const queryClient = createQueryClient()

  const product = await queryClient.fetchQuery({
    queryKey: queryKeys.products.detail(params.handle, region.id),
    queryFn: () =>
      listProducts({
        countryCode: IRAN_COUNTRY_CODE,
        queryParams: {
          handle: params.handle,
          fields:
            "*variants.calculated_price,+variants.inventory_quantity,*variants.images,+metadata,+tags,*categories",
        },
      }).then(({ response }) => response.products[0] ?? null),
  })

  if (!product) {
    notFound()
  }

  const categories = await listCategories()

  return (
    <HydrationBoundary state={dehydrate(queryClient)}>
      <Product
        handle={params.handle}
        product={product}
        categories={categories}
        region={region}
        countryCode={IRAN_COUNTRY_CODE}
        images={product.images ?? []}
      />
    </HydrationBoundary>
  )
}
