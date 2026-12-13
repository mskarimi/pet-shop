"use client"

import { t } from "@lib/i18n"
import { IconBadge, clx } from "@modules/common/components/ui"
import {
  SelectHTMLAttributes,
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from "react"

import ChevronDown from "@modules/common/icons/chevron-down"

type NativeSelectProps = {
  placeholder?: string
  errors?: Record<string, unknown>
  touched?: Record<string, unknown>
} & Omit<SelectHTMLAttributes<HTMLSelectElement>, "size">

export const CartItemSelect = forwardRef<HTMLSelectElement, NativeSelectProps>(
  (
    { placeholder = t("cart.selectQuantity"), className, children, ...props },
    ref,
  ) => {
    const innerRef = useRef<HTMLSelectElement>(null)
    const [isPlaceholder, setIsPlaceholder] = useState(false)

    useImperativeHandle<HTMLSelectElement | null, HTMLSelectElement | null>(
      ref,
      () => innerRef.current,
    )

    useEffect(() => {
      if (innerRef.current && innerRef.current.value === "") {
        setIsPlaceholder(true)
      } else {
        setIsPlaceholder(false)
      }
    }, [innerRef.current?.value])

    return (
      <div>
        <IconBadge
          onFocus={() => innerRef.current?.focus()}
          onBlur={() => innerRef.current?.blur()}
          className={clx(
            "relative flex items-center text-small leading-5 font-normal border text-ui-fg-base group",
            className,
            {
              "text-ui-fg-subtle": isPlaceholder,
            },
          )}
        >
          <select
            ref={innerRef}
            {...props}
            className="h-full w-full appearance-none rounded-full border-none bg-transparent ps-2 pe-6 text-center focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-emerald-600"
          >
            <option disabled value="">
              {placeholder}
            </option>
            {children}
          </select>
          <span aria-hidden="true" className="pointer-events-none absolute end-2 flex">
            <ChevronDown />
          </span>
        </IconBadge>
      </div>
    )
  },
)

CartItemSelect.displayName = "CartItemSelect"
