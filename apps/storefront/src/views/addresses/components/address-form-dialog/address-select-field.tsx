import type { Control, FieldPath } from "react-hook-form"

import {
  FormControl,
  FormField,
  FormItem,
  FormLabel,
  FormMessage,
} from "@components/ui/form"
import { Select } from "@components/ui/select"
import type { PathType } from "@components/ui/type"
import type { LocationCity, LocationProvince } from "@services/locations"

import type { AddressFormValues } from "./schema"

type AddressSelectFieldProps<TOption extends LocationProvince | LocationCity> =
  {
    control: Control<AddressFormValues>
    label: string
    name: FieldPath<AddressFormValues>
    value?: TOption
    options: TOption[]
    placeholder: string
    searchPlaceholder: string
    emptyText: string
    disabled?: boolean
    required?: boolean
    onValueChange: (value?: TOption) => void
  }

export function AddressSelectField<
  TOption extends LocationProvince | LocationCity,
>({
  control,
  label,
  name,
  value,
  options,
  placeholder,
  searchPlaceholder,
  emptyText,
  disabled = false,
  required = false,
  onValueChange,
}: AddressSelectFieldProps<TOption>) {
  return (
    <FormField
      control={control}
      name={name}
      render={({ field, fieldState }) => (
        <FormItem>
          <FormLabel className="text-sm font-semibold text-slate-800">
            {label}
            {required ? <span className="text-rose-500"> *</span> : null}
          </FormLabel>
          <FormControl>
            <Select
              options={options}
              value={value}
              valueKey={"code" as PathType<TOption>}
              labelKey={"name" as PathType<TOption>}
              searchKey={"name" as PathType<TOption>}
              onValueChange={(nextValue) => {
                field.onChange(nextValue?.name ?? "")
                onValueChange(nextValue)
              }}
              placeholder={placeholder}
              searchPlaceholder={searchPlaceholder}
              emptyText={emptyText}
              disabled={disabled}
              portalled={false}
              triggerClassName="h-12 rounded-2xl border-slate-200 bg-slate-50 text-base focus-visible:ring-emerald-500"
              contentClassName="z-[60]"
              variant={fieldState.error ? "error" : "default"}
            />
          </FormControl>
          <FormMessage />
        </FormItem>
      )}
    />
  )
}
