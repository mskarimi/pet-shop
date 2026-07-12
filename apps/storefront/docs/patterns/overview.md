# Implementation patterns

This catalog uses neutral names; repository files listed at the end are evidence, not page-specific templates.

## Route to view

**Use when:** adding a page. **Do not use when:** a route only redirects/not-founds. Flow: `src/app/.../page.tsx -> src/views/<feature>/index.tsx -> sections/components`. Keep metadata/params/prefetch in the server route and UI in the view.

```tsx
export default async function EntityPage({ params }: Props) {
  const { id } = await params
  return <EntityView id={id} />
}
```

Mistakes: marking the route client-side, putting form/query orchestration into metadata, or duplicating layout chrome.

## Server prefetch and hydration

**Use when:** initial data benefits SEO/first render and the client continues with the same query. **Do not use when:** no client consumer or prefetch exists.

```tsx
const queryClient = createQueryClient()
await queryClient.prefetchQuery(entityQueryOptions(id))
return (
  <HydrationBoundary state={dehydrate(queryClient)}>
    <EntityView id={id} />
  </HydrationBoundary>
)
```

The key/options must match exactly; use authenticated server headers when required. Mistakes: empty boundaries, distinct server/client keys, or passing nonserializable clients.

## Query and mutation

**Use when:** client UI owns fetched server state or a user mutation. **Do not use when:** a server route only needs one render-time read.

```ts
export const useEntityQuery = (id?: string) =>
  useQuery({
    queryKey: queryKeys.entities.detail(id ?? ""),
    queryFn: () => EntityService.retrieve(id!),
    enabled: Boolean(id),
  })

export const useUpdateEntityMutation = () => {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: EntityService.update,
    onSuccess: () =>
      queryClient.invalidateQueries({ queryKey: queryKeys.entities.all }),
  })
}
```

Mistakes: component URLs, ad hoc keys, missing dependent `enabled`, local copies, or invalidating only detail when lists/totals also changed.

## Pagination and infinite loading

Use offset pagination plus `keepPreviousData` for explicit pages; use `infiniteQueryOptions` with a stable input key, fixed limit, and `getNextPageParam` for append-on-scroll. Do not load an unbounded list or mix page and infinite cache shapes under one key. Render a first-page skeleton separately from next-page pending UI.

## Loading, empty, and error states

Use route `loading.tsx` for navigation suspension and feature skeletons for query loading. Check error before empty; show a localized retry only when repeat is safe. Empty states should explain the absence and provide an appropriate action. Skeleton geometry should mirror final content.

## Dialog/form and confirmation

Use shared Radix-based `Dialog`, controlled `open`, localized title/description, deliberate reset on open, pending-disabled actions, and inline alert/status. Destructive confirmation should retain focus behavior and close only after success. Do not use a dialog for navigation-sized content or duplicate mutation logic between mobile/desktop presentations.

## Conditional/responsive actions

Derive availability from backend data and local selection, render the same handler across responsive presentations, and keep fixed mobile actions above bottom navigation with content padding. Do not interpret hidden UI as authorization.

## Localized money/text

Pass raw Rial to `convertToLocale`; convert user Toman to Rial once at the input boundary. Use `t("entity.action")` for static copy and format dynamic values before interpolation. Do not concatenate untranslated sentences or render raw amounts.

## Authenticated page and redirect

Decide authentication on the server from `retrieveCustomer`; choose account parallel slot or redirect before rendering. Client callbacks must be validated relative paths. Do not rely on client-only visibility or browser-readable tokens.

## Payment result

Parse only supported parameter aliases, choose exactly one independent flow, fetch sanitized backend result/status, and clear/invalidate only after verified completion. Online order, wallet order, and top-up results must not share inferred success logic. Query parameters never prove success.

## Repository references inspected

Product/category/checkout/account/payment-result routes; `src/queries/{keys,orders,category-products,wallet,cart-cache}.ts`; address dialog; checkout fixed actions; feature skeleton/empty components; `src/lib/util/money.ts`.
