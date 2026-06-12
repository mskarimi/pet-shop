import { type ChangeEvent, type ComponentProps } from "react"

import { cn, numWithComma, onlyNumberValue } from "@lib/utils"

export interface InputProps extends ComponentProps<"input"> {
  numerical?: boolean
  numberWithComma?: boolean
  maxLength?: number
}

export function Input(props: InputProps) {
  const {
    className,
    type = "text",
    numerical,
    numberWithComma,
    value,
    onChange,
    maxLength,
    ...rest
  } = props

  const isNumber = !!numerical || !!numberWithComma
  const finalType = isNumber ? "text" : type

  const onChangeHandler = (event: ChangeEvent<HTMLInputElement>) => {
    if (isNumber) {
      event.target.value = onlyNumberValue(event.target.value)
    }
    if (maxLength) {
      if (event.target.value.length <= maxLength) {
        onChange?.(event)
      }
    } else {
      onChange?.(event)
    }
  }

  return (
    <input
      type={finalType}
      data-slot="input"
      className={cn(
        "flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm transition-colors file:border-0 file:bg-transparent file:text-sm file:font-medium placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50",
        className,
      )}
      value={numberWithComma && value ? numWithComma(value?.toString()) : value}
      onChange={onChangeHandler}
      {...rest}
    />
  )
}

export default Input
