# Money and currency

Persisted Medusa/custom-module values and API request/response amounts are Rial. The configured currency used by wallet code is lowercase `irr`. Never divide amounts before sending them to the backend.

The frontend display boundary is `apps/storefront/src/lib/util/money.ts`:

- `convertToLocale` accepts number/string/null, strips commas from strings, divides a valid backend Rial value by 10, formats with `Intl.NumberFormat("fa-IR")`, and appends `تومان`.
- Invalid/missing values render `—`.
- `currency_code` is accepted but not used to choose conversion or a symbol. Therefore this utility assumes all displayed backend amounts are Rial.
- Product, cart, order, wallet, and payment-result UI should reuse this utility rather than format raw amounts.

Wallet top-up is the reverse input boundary: `wallet-top-up-form.tsx` accepts a positive integer Toman string, removes formatting, multiplies by 10, and sends an integer Rial amount. The backend validator rejects non-positive or unsafe-integer amounts and explicitly describes them as Rial.

Medusa totals, payment collection/session amounts, captures, store-credit debits/credits, cancellation refunds, wallet balances, and top-up records must be compared in raw Rial. Do not round or format before financial comparisons.

Needs verification: the seed/catalog and all future regions must remain Rial-only, because `convertToLocale` ignores `currency_code` and always performs the Rial-to-Toman conversion.
