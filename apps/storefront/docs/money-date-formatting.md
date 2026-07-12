# Money and date formatting

`Canonical`: persisted/API commerce values are Rial (`irr`). Keep raw entity values in Rial for requests, cache, comparisons, totals, payment, credits, and refunds. UI prices and user-entered top-up amounts are Toman.

`src/lib/util/money.ts` is the display boundary. `convertToLocale` parses number/string/null, divides Rial by 10, formats with `Intl.NumberFormat("fa-IR")`, appends `تومان`, and renders `—` for invalid/missing values. Its `currency_code` parameter does not alter behavior. Product price helpers already return formatted display strings.

The verified input boundary is wallet top-up: normalize a positive integer Toman string, multiply by 10 once, and send integer Rial. Do not scatter `/ 10` or `* 10`; the only production conversion matches these two boundaries. Zero is displayable; form rules may reject zero input. Do not round/format raw values before business comparisons.

Dates are less centralized. Order and wallet feature utilities validate `Date` then use `Intl.DateTimeFormat("fa-IR")`; one older order module uses `toDateString()` and is `Legacy`. Order detail utilities inspect payment capture/payment timestamps separately from `created_at`; preserve semantic source selection. `Needs verification`: application timezone policy, whether `fa-IR` must explicitly request the Persian calendar, and the source date for new payment states. Runtime timezone follows deployment/browser because no explicit `timeZone` was found.

`Needs verification`: all future regions remain Rial-only, because `convertToLocale` ignores currency code. See the repository [money rules](../../../docs/money-and-currency.md).
