import type { Control, FieldPath } from "react-hook-form"

import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@components/ui/form"
import { Input } from "@components/ui/input"
import { cn } from "@lib/utils"

import type { AddressFormValues } from "./schema"

type AddressInputProps = {
  control: Control<AddressFormValues>
  label: string
  name: FieldPath<AddressFormValues>
  autoComplete: string
  required?: boolean
  type?: string
  numerical?: boolean
  className?: string
}

export function AddressInput({
  control,
  label,
  name,
  autoComplete,
  required = false,
  type = "text",
  numerical = false,
  className,
}: AddressInputProps) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem className={cn("min-w-0", className)}>
          <FormLabel className="text-sm font-semibold text-slate-800">
            {label}
            {required ? <span className="text-rose-500"> *</span> : null}
          </FormLabel>
          <FormControl>
            <Input
              type={type}
              autoComplete={autoComplete}
              numerical={numerical}
              aria-required={required}
              className="h-12 rounded-2xl border-slate-200 bg-slate-50 text-base focus-visible:ring-emerald-500"
              variant={fieldState.error ? "error" : "default"}
              {...field}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
