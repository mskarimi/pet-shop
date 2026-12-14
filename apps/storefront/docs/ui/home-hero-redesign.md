# Homepage hero banner

The storefront owns the [homepage hero](../../src/views/home/sections/hero-section.tsx), including its Persian i18next copy, local image, and `/categories` link destination. The storefront reads published FAQ and SEO from Strapi independently; the legacy CMS `sections.hero` field on `home-page` is unused by the storefront.

- At 1024 px and above, the headline and paw-shaped link sit on the right, the illustration sits on the left, and the four store guarantees share one row. Below 1024 px, the illustration appears above the centered headline and paw-shaped link, and the guarantees form a 2 × 2 grid.
- The supplied illustration is stored at [`public/images/home/dog-cat-hugging.jpeg`](../../public/images/home/dog-cat-hugging.jpeg) and loaded with `next/image` from `/images/home/dog-cat-hugging.jpeg`.
- Decorative SVGs stay out of the accessibility tree (`aria-hidden="true"`), and paw CTA animations opt in only under `prefers-reduced-motion: no-preference`.
