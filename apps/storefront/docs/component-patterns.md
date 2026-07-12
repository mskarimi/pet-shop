# Component patterns

`src/components/ui` contains current primitives and broadly reusable widgets; `src/components/image-gallery.tsx` is another shared component. Feature UI belongs under `src/views/<feature>`. `src/modules` remains active but is the older Medusa-derived organization.

```txt
Is it a primitive or cross-domain widget?
  -> src/components/ui (or src/components for a non-primitive peer)
Is it shared only inside one domain?
  -> src/views/<feature>/components
Does it compose a page-sized region?
  -> src/views/<feature>/sections
Is an existing src/modules component already the owner?
  -> extend it narrowly; do not duplicate or relocate incidentally
```

Use typed props, named callbacks, `className` passthrough on reusable components, and `React.forwardRef` where the primitive must expose its DOM node. `Button` composes Radix `Slot`, variants, sizes, pending/disabled styling, and a forwarded ref; `Dialog` composes Radix primitives with focus/portal behavior. Prefer composition (`asChild`, children, trigger props) over boolean-prop multiplication.

Controlled and uncontrolled modes are both supported where justified: `src/components/ui/select.tsx` implements both, while forms commonly control inputs. Keep ownership explicit and do not switch modes during a component lifetime. Client boundaries are required for events, hooks, effects, browser APIs, and React Query hooks; place them at the interactive subtree.

Loading must prevent duplicate action and preserve a stable label/state. Put skeletons near the layout they mirror, empty/error states in feature sections, and route-level loading in `src/app` when navigation itself suspends. Mobile and desktop variants may share data/handlers; avoid duplicating business logic. Fixed actions must account for the mobile navigation.

Extract a component when it has a coherent responsibility, meaningful reuse, or isolates an interactive boundary—not merely because JSX is long. Accessible names, labels, keyboard behavior, focus management, `role="alert"` for errors, and visible focus are required; rely on Radix behavior only after preserving its wiring.

## Repository references inspected

`src/components/ui/button.tsx`, `dialog.tsx`, `form.tsx`, `select.tsx`, `bottom-sheet.tsx`; address dialog, product mobile actions, checkout, skeletons, and empty states.
