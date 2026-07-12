# Performance

Verified performance mechanisms are Server Components by default, React Query caching/hydration, parallel awaits in category loading, paginated orders, infinite category products, `next/image`, and skeleton/loading boundaries. Category products calculate pages with a fixed limit; no virtualization is used even though `react-window` is installed. Images are configured `unoptimized: true`, so `next/image` supplies layout/component behavior but not Next optimization.

Keep client boundaries low, reuse query keys/options to deduplicate requests, prefetch only data consumed by the hydrated subtree, and use pagination/infinite loading for unbounded lists. Start independent server work together as category loading does. Do not serialize a QueryClient or duplicate large entities into client props/cache.

No `next/dynamic` use or deliberate bundle-splitting policy was found. Memoization is used around derived product/form/slider values; apply it only to meaningful computation or stable dependencies. No general `React.memo`, resource hint, or content-visibility convention exists.

`Should not be copied`: empty hydration boundaries, making a page client-side for one control, duplicate requests with different keys, eager loading of an unbounded list, or adding memoization/virtualization without evidence. The React/Next review skill supports keeping server boundaries small and avoiding waterfalls, but repository behavior and measured need decide changes.
