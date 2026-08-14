import type { HttpTypes } from "@medusajs/types"
import { getLineItemOptions } from "./utils"

type LineItemOptionsProps = {
  variant: HttpTypes.StoreProductVariant | undefined
  "data-testid"?: string
}

const LineItemOptions = ({
  variant,
  "data-testid": dataTestid,
}: LineItemOptionsProps) => {
  const options = getLineItemOptions(variant)

  if (!options.length) {
    return null
  }

  return (
    <ul
      data-testid={dataTestid}
      className="m-0 flex w-full list-none flex-col gap-1 overflow-hidden p-0 text-sm font-semibold text-slate-500"
    >
      {options.map((option, index) => (
        <li key={`${option.title}-${option.value}-${index}`}>
          {option.title}: {option.value}
        </li>
      ))}
    </ul>
  )
}

export default LineItemOptions
