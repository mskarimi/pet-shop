# Forms and validation

React Hook Form 7 and Zod 4 are installed. `Canonical` for a new multi-field validated form: co-locate a Zod schema with the feature form, create localized validation messages from `useTranslate`, initialize `useForm` with complete defaults, render through `src/components/ui/form.tsx`, normalize digits at the input boundary, call a query mutation/server action, prevent repeat submit, and show field plus form-level errors.

```txt
translated schema -> useForm(defaultValues, resolver)
  -> shared Form/Input/field components
  -> normalized typed values
  -> mutation/server action
  -> invalidate cache, show localized result, reset/close deliberately
```

The address form uses a custom Zod-to-React-Hook-Form resolver because no resolver package is installed. Wallet top-up uses `safeParse` and `form.setError`. `Common`: small/profile and OTP forms use controlled local state and manual validation. This is acceptable for simple step/state workflows; do not claim one universal form abstraction exists.

Use `noValidate` when application validation owns messages. Keep labels associated by `htmlFor`, connect help/error IDs, set appropriate `autoComplete`, and use `dir="ltr"` only for isolated phone/code values. Pending state disables submission. On dialog open, reset defaults and dependent selections; on success, deliberately close/reset or retain state based on UX. Map API errors to a localized fallback without leaking backend internals.

`Should not be copied`: adding a form library, uncontrolled/controlled switching, untranslated validation, sending formatted numbers, losing server errors, closing before mutation success, and leaving a submit enabled while pending.

## Repository references inspected

Address form/schema, wallet top-up form, OTP form, profile form, `src/components/ui/form.tsx`, and `src/lib/utils.ts` digit helpers.
