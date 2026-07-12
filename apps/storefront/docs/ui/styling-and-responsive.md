# Styling and responsive behavior

Tailwind CSS 3 is canonical; use `cn` from `src/lib/utils.ts` (`clsx` + `tailwind-merge`) for conditional/overridable classes. The Medusa preset plus `tailwind.config.ts` defines custom grey, radii, IRANSans, animations, and named screens. Default Tailwind breakpoints still exist; code uses `sm`, `md`, and custom `small` (1024px). Therefore `md` is important for mobile navigation/layout, but not the only project breakpoint.

The UI is mobile-first in most current views: base styles target phones, then `small:`/`md:` add rows, grids, and desktop sizing. Root `(main)` clears the fixed mobile navigation with `pb-24 md:pb-0`; fixed checkout/product actions must preserve equivalent clearance/safe positioning. Dialogs, bottom sheets, horizontal product rows, and overflow containers require real small-screen inspection.

Prefer logical RTL-safe alignment and flex/grid gap over directional margins. Explicit left/right and `text-left/right` remain common for numeric isolation and some designs; determine intent before copying. Use existing typography/colors/radii and component variants. Preserve focus-visible, hover, active, pending, disabled, and reduced interaction states. Skeleton dimensions should match final layout to reduce shift.

`Needs verification`: a formal design-token policy, minimum supported browser/viewport, safe-area inset policy, and dark-mode product requirement. Tailwind is configured with class dark mode, but root fixes `data-mode="light"` and no switch was found.

## Responsive review checklist

- Smallest supported viewport (`Needs verification`; at least inspect 320px because a custom screen exists).
- Below `md`, at `md`, custom `small`/desktop, and large desktop.
- RTL alignment, directional icons, and long Persian text.
- Loading, empty, error, and validation states.
- Dialog/bottom-sheet focus and scrolling.
- Fixed actions and mobile bottom-navigation overlap.
- Horizontal overflow and touch targets.
