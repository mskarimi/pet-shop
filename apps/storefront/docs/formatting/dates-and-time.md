# Dates and time

Date formatting is not centralized. Order and wallet feature utilities validate `Date` and then use `Intl.DateTimeFormat("fa-IR")`; one older order module uses `toDateString()` and is `Legacy` and `Should not be copied`.

Order detail utilities inspect payment capture and payment timestamps separately from `created_at`; preserve semantic source selection. Keep raw API date-time strings unchanged in service and cache types, then parse and format them at a verified presentation or formatting boundary.

`Needs verification`: the application timezone policy, whether `fa-IR` must explicitly request the Persian calendar, and the semantic source date for new payment states. Runtime timezone follows the deployment or browser because no explicit `timeZone` was found.

See [i18n and RTL](../ui/i18n-and-rtl.md) for locale and digit guidance.
