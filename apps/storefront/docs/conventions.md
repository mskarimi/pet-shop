# Conventions

Labels describe evidence strength, not aspirations.

| Area | Classification | Rule/observation |
| --- | --- | --- |
| TypeScript | `Canonical` | `strict: true`, `noEmit`, bundler resolution, and aliases from `tsconfig.json`. Avoid `any`; use `unknown` plus narrowing. |
| Build typing | `Needs verification` | No typecheck script; Next build ignores TypeScript errors. |
| Components/types | `Canonical` | PascalCase component/type names; props use `<Name>Props`; hooks begin `use`; event handlers generally begin `handle` or `on`. |
| Files | `Common` | Kebab-case component files; feature boundary `index.ts(x)` files are widespread. |
| Services | `Canonical` | Domain object names such as `entityService`; methods are verbs (`list`, `retrieve`, `update`). Server orchestration uses action verbs. |
| Query keys | `Canonical` | Add factories under `queryKeys` in `src/queries/keys.ts`; never inline an equivalent. |
| Schemas | `Common` | Zod factories use `create...Schema`; schemas are co-located with their form. Manual validation also exists. |
| Imports | `Common` | External, aliased internal, then relative groups; exact ordering is not lint-enforced. Prefer configured aliases across layers and relative imports within a feature. |
| Exports | `Acceptable variation` | Named exports dominate; view defaults and barrels also exist. Match the owning folder. |
| Nullability | `Canonical` | Preserve API nullability and use `null` for an explicitly absent fetched entity; do not erase distinctions by casting. |
| Errors | `Canonical` | Narrow `unknown`; Axios becomes `ApiError`; map to localized UI fallback at the presentation boundary. |
| Comments/TODO | `Common` | Explain constraints, not syntax. Existing TODOs are not authorization to extend scope. |
| Constants | `Common` | Upper snake case in feature `constants/index.ts` or `src/lib/constants.tsx`. No project enum convention is established. |
| Feature flags | `Needs verification` | No frontend feature-flag system was found. |

`Should not be copied`: broad casts, `any` used to hide contract mismatch, dead exports, duplicated transformations, hardcoded endpoint strings outside services, hardcoded new UI copy, unrelated cleanup, and eslint suppression without a verified reason. Optional chaining is common for nullable API relations; it must not hide a required invariant. Async names need not start with `async`; use a domain verb.

`Legacy`: hardcoded English strings remain in older modules/data errors, direct date rendering exists in `src/modules/order`, and `src/modules` follows a different folder/export shape. Treat these as evidence to preserve behavior, not templates for new code.
