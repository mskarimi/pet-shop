# Folder structure

The application has no `src/pages`, top-level `src/hooks`, `src/services`, `src/schemas`, `src/providers`, `src/config`, `src/constants`, `src/query`, `src/store`, tests, or mocks directories.

```txt
apps/storefront/
├── public/fonts/             # bundled IRANSansX assets
├── scripts/fetch-openapi.js  # regenerates openapidoc.json from localhost:9000
├── src/app/                  # App Router entries, layouts, route states
├── src/views/<feature>/      # current feature composition
├── src/components/ui/        # current reusable UI/components
├── src/modules/              # shared and Medusa-derived older components
├── src/queries/              # React Query keys/options/hooks/cache helpers
├── src/lib/api/              # Axios client, errors, endpoint services
├── src/lib/data/             # authenticated server actions/orchestration
├── src/lib/i18n/             # i18next server/client setup and resources
├── src/lib/react-query/      # QueryClient and root provider
├── src/lib/util/             # narrow utilities
├── src/styles/               # global CSS and fonts
└── src/types/                # truly global types
```

`Canonical`: thin route entries and a domain folder at `src/views/<feature>/`, using only the subfolders needed: `components`, `sections`, `hooks`, `services`, `types`, `constants`, `utils`. Co-locate a schema or helper with the component it exclusively serves, as the address dialog does. `Common`: `index.ts(x)` at view/subfolder boundaries. Direct imports also occur. Avoid adding barrels to primitives merely for aesthetics; the existing `src/components/ui/index.ts` is supported, not a mandate.

`Legacy`: `src/modules` uses Medusa-starter folder-per-component and `index.tsx`. It still owns active layout, order, common, shipping, and skeleton code, so do not move it incidentally. `Should not be copied`: empty folder scaffolding and a new shared abstraction used by only one feature.

| New code type | Preferred location | Notes |
| --- | --- | --- |
| Route entry/state | `src/app/<segments>/page.tsx`, `loading.tsx`, `not-found.tsx` | Keep declarative and server-first. |
| Page view | `src/views/<feature>/index.tsx` | Compose sections; client only when required. |
| Shared UI component | `src/components/ui/<name>.tsx` | Current primitives and cross-domain widgets share this folder. |
| Feature component | `src/views/<feature>/components/<name>.tsx` | Use a folder for a multi-file compound component. |
| API service | `src/lib/api/services/<domain>.ts` | Typed endpoint paths only. |
| Query hook/options | `src/queries/<domain>.ts`, `*-options.ts` | Keys belong only in `src/queries/keys.ts`. |
| Schema | Beside its owning feature form | There is no global schema directory. |
| Utility | Feature `utils/` or `src/lib/util/<name>.ts` | Promote only after cross-domain reuse. |
| Type | Feature `types/` or `src/types/` | API types normally live with their service. |
| Translation | `src/lib/i18n/locales/fa/common.json` | Single verified namespace/language. |
| Styles/assets | `src/styles`, `public/` | Prefer Tailwind for component styling. |
| Test | `Needs verification` | No storefront test convention exists. |

Name React components/types in PascalCase, hooks `useX`, functions/files in the neighboring convention (mostly kebab-case files), and feature folders in lowercase. Create a feature folder when a route/domain needs multiple collaborating files; keep a one-off helper co-located rather than manufacturing a layer.

## View dependencies

- Reserve `src/views/<feature>/` for feature composition and feature-owned code. Do not create `src/views/shared` or re-export shared UI through `src/views`. Import reusable UI directly from `@components/ui` or `@components/ui/<name>`.
- Data and query code must resolve shared types and utilities outside `src/views`. Keep API contracts with their services, shared types in `src/types`, and shared pure utilities in `src/lib/util`.
