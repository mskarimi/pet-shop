# Accessibility

Use semantic headings, sections, lists, buttons, links, and forms. Inputs require visible or accessible labels and associated help/error text. Existing forms use `htmlFor`, `aria-describedby`, `role="alert"`, `role="status"`, required/autocomplete attributes, and disabled pending submit states; preserve these patterns.

Radix Dialog/Popover/Accordion and Headless UI provide keyboard/focus foundations only when triggers, portals, titles, descriptions, and close controls remain connected. Icon-only buttons need an accessible name. Interactive cards must be keyboard-operable without nesting conflicting controls. Prefer `disabled` when an action truly cannot run; use `aria-disabled` only when it must remain focusable and prevent activation manually.

Do not convey status only through emerald/rose color; retain text/icon/role. Keep visible focus styles and adequate touch targets. Loading regions should expose stable text or status where the wait matters; skeletons alone are visual. RTL does not change reading order requirements—keep DOM order logical and isolate LTR codes rather than reversing content.

`Needs verification`: automated accessibility tooling, a minimum contrast/touch-target standard, and a project-wide live-region/loading announcement convention. No frontend accessibility tests exist.
