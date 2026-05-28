import { Metadata } from "next"
import { notFound } from "next/navigation"

import { IRAN_COUNTRY_CODE } from "@lib/constants"
import { listProducts } from "@lib/data/products"
import { getIranRegion } from "@lib/data/regions"
import { t } from "@lib/i18n"
import ProductTemplate from "@modules/products/templates"
import { HttpTypes } from "@medusajs/types"

type Props = {
  params: Promise<{ handle: string }>
  searchParams: Promise<{ v_id?: string }>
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
      }.`
    )
    return []
  }
}

function getImagesForVariant(
  product: HttpTypes.StoreProduct,
  selectedVariantId?: string
) {
  if (!selectedVariantId || !product.variants) {
    return product.images
  }

  const variant = product.variants!.find((v) => v.id === selectedVariantId)
  if (!variant || !variant.images?.length) {
    return product.images
  }

  const imageIdsMap = new Map(variant.images!.map((i) => [i.id, true]))
  return product.images?.filter((i) => imageIdsMap.has(i.id)) ?? null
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
  const searchParams = await props.searchParams

  const selectedVariantId = searchParams.v_id

  if (!region) {
    notFound()
  }

  const pricedProduct = await listProducts({
    countryCode: IRAN_COUNTRY_CODE,
    queryParams: { handle: params.handle },
  }).then(({ response }) => response.products[0])

  if (!pricedProduct) {
    notFound()
  }

  const images = getImagesForVariant(pricedProduct, selectedVariantId)

  return (
    <ProductTemplate
      product={pricedProduct}
      region={region}
      countryCode={IRAN_COUNTRY_CODE}
      images={images ?? []}
    />
  )
}
