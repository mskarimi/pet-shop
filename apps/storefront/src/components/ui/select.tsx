"use client"

import { Check, ChevronDown, X } from "@medusajs/icons"

import {
  type ComponentPropsWithoutRef,
  type ReactNode,
  useEffect,
  useMemo,
  useState,
} from "react"

import { Button } from "@components/ui/button"
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
} from "@components/ui/command"
import { Popover, PopoverContent, PopoverTrigger } from "@components/ui/popover"
import { useTranslate } from "@lib/i18n/client"
import { cn } from "@lib/utils"
import { PathType } from "@components/ui/type"

export type SelectOption = object
export type SelectVariant = "default" | "success" | "error"

type SelectTriggerProps = Omit<
  ComponentPropsWithoutRef<"button">,
  "className" | "defaultValue" | "disabled" | "onChange" | "onSelect" | "value"
>

export interface SelectProps<
  T extends SelectOption,
> extends SelectTriggerProps {
  id?: string
  options: T[]
  valueKey: PathType<T>
  labelKey: PathType<T>
  searchKey: PathType<T>
  disabledKey?: (option: T) => boolean
  value?: T
  defaultValue?: T
  onValueChange?: (value?: T) => void
  placeholder?: string
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  clearable?: boolean
  portalled?: boolean
  variant?: SelectVariant
  className?: string
  triggerClassName?: string
  contentClassName?: string
}

const variantClasses: Record<Exclude<SelectVariant, "default">, string> = {
  success:
    "border-emerald-500 hover:border-emerald-500 focus-visible:ring-emerald-500",
  error: "border-rose-500 hover:border-rose-500 focus-visible:ring-rose-500",
}

function getOptionProperty<T extends SelectOption>(
  option: T,
  key: PathType<T>,
) {
  return String(key)
    .split(".")
    .reduce<unknown>((value, keyPart) => {
      if (value === null || value === undefined || typeof value !== "object") {
        return undefined
      }

      return (value as Record<string, unknown>)[keyPart]
    }, option)
}

function getStringValue<T extends SelectOption>(
  option: T,
  keySelector: PathType<T>,
) {
  const value = getOptionProperty(option, keySelector)

  if (value === null || value === undefined) {
    return ""
  }

  switch (typeof value) {
    case "string":
      return value
    case "number":
    case "bigint":
    case "boolean":
      return value.toString()
    default:
      return ""
  }
}

function getOptionKey<T extends SelectOption>(
  option: T,
  valueKey: PathType<T>,
) {
  return getStringValue(option, valueKey)
}

function getOptionLabel<T extends SelectOption>(
  option: T,
  labelKey: PathType<T>,
) {
  return getOptionProperty(option, labelKey) as ReactNode
}

function getOptionSearchValue<T extends SelectOption>(
  option: T,
  searchKey: PathType<T>,
  valueKey: PathType<T>,
) {
  return [getStringValue(option, searchKey), getStringValue(option, valueKey)]
    .filter(Boolean)
    .join(" ")
}

function isOptionDisabled<T extends SelectOption>(
  option: T,
  disabledKey?: (option: T) => boolean,
) {
  return disabledKey ? disabledKey(option) : false
}

function isSameOption<T extends SelectOption>(
  option: T,
  selectedOption: T | undefined,
  valueKey: PathType<T>,
) {
  return selectedOption
    ? Object.is(
        getOptionProperty(option, valueKey),
        getOptionProperty(selectedOption, valueKey),
      )
    : false
}

export function Select<T extends SelectOption>(props: SelectProps<T>) {
  const {
    options,
    id,
    valueKey,
    labelKey,
    searchKey,
    disabledKey,
    value,
    defaultValue,
    onValueChange,
    placeholder,
    searchPlaceholder,
    emptyText,
    disabled = false,
    clearable = false,
    portalled = true,
    variant = "default",
    className,
    triggerClassName,
    contentClassName,
    ...triggerProps
  } = props
  const { t } = useTranslate()
  const [open, setOpen] = useState(false)
  const [internalValue, setInternalValue] = useState<T | undefined>(
    defaultValue,
  )
  const isControlled = "value" in props
  const selectedValue = isControlled ? value : internalValue
  const selectedOption = useMemo(
    () =>
      options.find((option) => isSameOption(option, selectedValue, valueKey)),
    [options, selectedValue, valueKey],
  )
  const resolvedPlaceholder = placeholder ?? t("select.placeholder")
  const hasValue = Boolean(selectedOption)
  const canClear = clearable && hasValue && !disabled

  useEffect(() => {
    if (!open) return

    if (selectedOption && isOptionDisabled(selectedOption, disabledKey)) {
      setOpen(false)
    }
  }, [disabledKey, open, selectedOption])

  const updateValue = (nextValue: T | undefined) => {
    if (!isControlled) {
      setInternalValue(nextValue)
    }
    onValueChange?.(nextValue)
  }

  const handleSelect = (option: T) => {
    if (disabled || isOptionDisabled(option, disabledKey)) return

    updateValue(option)
    setOpen(false)
  }

  const handleClear = () => {
    if (disabled) return

    updateValue(undefined)
    setOpen(false)
  }

  return (
    <Popover
      open={open}
      onOpenChange={(nextOpen) => !disabled && setOpen(nextOpen)}
      modal
    >
      <div className={cn("relative w-full", className)}>
        <PopoverTrigger asChild>
          <Button
            id={id}
            type="button"
            variant="outline"
            {...triggerProps}
            role="combobox"
            aria-expanded={open}
            aria-disabled={disabled}
            disabled={disabled}
            className={cn(
              "h-10 w-full justify-between border-slate-200 bg-white px-3 py-2 text-start font-normal shadow-sm hover:bg-white",
              !hasValue && "text-slate-400",
              canClear && "pl-8",
              triggerClassName,
              variant !== "default" && variantClasses[variant],
            )}
          >
            <span className="min-w-0 flex-1 truncate">
              {selectedOption
                ? getOptionLabel(selectedOption, labelKey)
                : resolvedPlaceholder}
            </span>
            <ChevronDown
              className="size-4 shrink-0 opacity-50"
              aria-hidden="true"
            />
          </Button>
        </PopoverTrigger>
        {canClear && (
          <button
            type="button"
            onClick={handleClear}
            className="absolute left-1 top-1/2 inline-flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-sm text-slate-400 transition-colors hover:bg-slate-100 hover:text-slate-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-slate-400"
            aria-label={t("select.clear")}
          >
            <X className="size-4" aria-hidden="true" />
          </button>
        )}
      </div>
      <PopoverContent
        align="start"
        portalled={portalled}
        onWheel={(e) => {
          e.stopPropagation()
        }}
        className={cn(
          "w-[var(--radix-popover-trigger-width)] overflow-hidden p-0",
          contentClassName,
        )}
      >
        <Command>
          <CommandInput
            placeholder={searchPlaceholder ?? t("select.searchPlaceholder")}
          />
          <CommandList className="max-h-[min(18rem,var(--radix-popover-content-available-height))] overscroll-contain">
            <CommandEmpty>{emptyText ?? t("select.empty")}</CommandEmpty>
            <CommandGroup>
              {options.map((option) => {
                const selected = isSameOption(option, selectedValue, valueKey)

                return (
                  <CommandItem
                    key={getOptionKey(option, valueKey)}
                    className="cursor-pointer"
                    value={getOptionSearchValue(option, searchKey, valueKey)}
                    disabled={isOptionDisabled(option, disabledKey)}
                    aria-selected={selected}
                    onSelect={() => handleSelect(option)}
                  >
                    <Check
                      className={cn(
                        "h-4 w-4",
                        selected ? "opacity-100" : "opacity-0",
                      )}
                      aria-hidden="true"
                    />
                    <span className="min-w-0 flex-1 truncate">
                      {getOptionLabel(option, labelKey)}
                    </span>
                  </CommandItem>
                )
              })}
            </CommandGroup>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  )
}
