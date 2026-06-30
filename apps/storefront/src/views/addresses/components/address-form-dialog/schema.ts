import type { FieldErrors, Resolver } from "react-hook-form"
import { z } from "zod"

import { isValidMobilePhone, isValidPostalCode } from "../../utils"

export type AddressFormValues = {
  addressId?: string
  country_code: string
  company: string
  first_name: string
  last_name: string
  province: string
  city: string
  address_1: string
  address_2: string
  phone: string
  postal_code: string
}

type Translate = (key: string) => string

const requiredString = (message: string) => z.string().trim().min(1, message)

export function createAddressFormSchema(t: Translate) {
  return z.object({
    addressId: z.string().optional(),
    country_code: requiredString(
      t("addresses.form.validation.countryRequired"),
    ),
    company: z.string().trim(),
    first_name: requiredString(
      t("addresses.form.validation.firstNameRequired"),
    ),
    last_name: requiredString(t("addresses.form.validation.lastNameRequired")),
    province: requiredString(t("addresses.form.validation.provinceRequired")),
    city: requiredString(t("addresses.form.validation.cityRequired")),
    address_1: requiredString(t("addresses.form.validation.addressRequired")),
    address_2: z.string().trim(),
    phone: requiredString(t("addresses.form.validation.phoneRequired")).refine(
      isValidMobilePhone,
      t("addresses.form.validation.phoneInvalid"),
    ),
    postal_code: requiredString(
      t("addresses.form.validation.postalCodeRequired"),
    ).refine(
      isValidPostalCode,
      t("addresses.form.validation.postalCodeInvalid"),
    ),
  }) satisfies z.ZodType<AddressFormValues>
}

export function createAddressFormResolver(
  schema: z.ZodType<AddressFormValues>,
): Resolver<AddressFormValues> {
  return async (values) => {
    const result = schema.safeParse(values)

    if (result.success) {
      return {
        values: result.data,
        errors: {},
      }
    }

    const errors = result.error.issues.reduce<FieldErrors<AddressFormValues>>(
      (fieldErrors, issue) => {
        const fieldName = issue.path[0] as keyof AddressFormValues | undefined

        if (!fieldName || fieldErrors[fieldName]) {
          return fieldErrors
        }

        fieldErrors[fieldName] = {
          type: issue.code,
          message: issue.message,
        }

        return fieldErrors
      },
      {},
    )

    return {
      values: {},
      errors,
    }
  }
}
