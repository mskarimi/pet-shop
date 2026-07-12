# UI conventions

- Persian/RTL is global: `lang="fa"`, `dir="rtl"`, IRANSansX fonts, `fa-IR` dates/numbers. Prefer logical `text-start`/`text-end`; use explicit `dir` for isolated result/dialog surfaces when needed.
- Use `src/components/ui` exports for buttons, forms, dialogs, inputs, sections, price display, and feedback. Use `cn` from `src/lib/utils.ts` for class composition.
- Feature UI belongs in `src/views/<feature>` with components and sections; keep route files declarative.
- Client files are only for interactivity. Do not make an entire page client-side merely to use one control.
- Handle loading, error, empty, pending, and disabled states. Existing mobile checkout uses a fixed bottom payment action above bottom navigation.
- Use `sonner` for mutation toast feedback where the surrounding feature does so; checkout uses inline localized errors.
- Never display raw backend amounts. Use `convertToLocale`; product helpers in `get-product-price.ts` already return formatted strings.
- Add accessible labels/pressed state and prevent duplicate submits while mutations are pending.

Tailwind is configured through the existing global styles/PostCSS setup. Preserve the current emerald/slate/rose visual language unless the task explicitly redesigns it.
