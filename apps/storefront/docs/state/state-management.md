# State management

| State | Owner |
| --- | --- |
| Backend entities and lists | Backend, represented in React Query cache |
| Query loading/error/freshness | React Query |
| Dialog, selection, draft quantity, slider step | Local component state |
| Multi-field input/validation | React Hook Form, or local state for verified simple forms |
| Shareable filter/sort | App Router search parameters |
| Translation/query infrastructure | Root providers |
| Authentication and active cart association | HTTP-only server cookies plus backend state |
| Persistent browser state | `Needs verification`; no local/session storage use found |

Zustand is installed but no import was found; do not introduce a global store merely because the dependency exists. React contexts found are component-level form internals, not an application state layer.

Do not copy React Query data into component state unless it is an intentional editable draft; if so, define synchronization/reset behavior. Do not create global state for a local dialog, store the same entity in unrelated keys without synchronized invalidation, use URL parameters for transient state without navigation value, or treat local storage as authoritative backend state.

Cart, customer, order, wallet, and payment state require impact tracing across both React Query invalidation and server cache/cookie actions. See [data fetching](../data/data-fetching.md).
