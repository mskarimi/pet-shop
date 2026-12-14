# Content Model

Schemas in `src/api/*/content-types/*/schema.json` and `src/components/{shared,sections}/*.json` are canonical. No localization plugin/options are configured.

## Types

| Type            | Kind       | Contract                                                                                                                                                                                                                |
| --------------- | ---------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `article`       | collection | Draft/publish. Required `title`, max-80 `description`, title-derived UID `slug`, `category`, `blocks`, and `viewCount` (integer, default `0`, min `0`); optional image-only `cover`, `author`, `seo`, `featured=false`. |
| `author`        | collection | Public representation is `name` and optional `avatar`; stored `email` is private; inverse articles.                                                                                                                     |
| `category`      | collection | Flat, non-draft taxonomy. Required `name` and name-derived UID `slug`; optional `description`, image-only `image`, and `seo`; inverse articles.                                                                         |
| `global`        | single     | Required `siteName`, `siteDescription`; optional favicon and `defaultSeo`.                                                                                                                                              |
| `about`         | single     | `title`, `blocks`.                                                                                                                                                                                                      |
| `home-page`     | single     | Draft/publish. Optional `sections.faq-section`, ordered `faqs` relation, and `shared.seo`. This is the only storefront FAQ entry point. The legacy `sections.hero` field has no storefront consumer.                                                                |
| `faq`           | collection | Draft/publish. Required `question` and plain-text/Markdown `answer`; optional non-negative `sortOrder=0` and inverse `homePage`.                                                                                        |
| `shipping-page` | single     | Draft/publish. Optional policy copy, structured sections/steps/notes, explicit related CTA, and `shared.seo`.                                                                                                           |
| `return-page`   | single     | Draft/publish. Optional policy copy, structured sections/steps/notes, explicit related CTA, and `shared.seo`.                                                                                                           |

`article.author` and `article.category` are many-to-one; inverse relations are `author.articles` and `category.articles`. There are no explicit unique fields beyond UID constraints. UIDs are identifiers: do not change a generated slug without checking consumers and seeded data.

## Components

| Component                 | Fields                                                                                |
| ------------------------- | ------------------------------------------------------------------------------------- |
| `shared.media`            | one image/file/video                                                                  |
| `shared.quote`            | title, body                                                                           |
| `shared.rich-text`        | rich-text body                                                                        |
| `shared.slider`           | optional multiple images                                                              |
| `shared.seo`              | required meta title/description; optional share image, canonical URL, `noIndex=false` |
| `sections.hero`           | legacy component, unused by storefront; optional eyebrow/description/local CTA/image and required title |
| `sections.faq-section`    | optional title, description                                                           |
| `sections.policy-content` | title, description, JSON string-array `items`                                         |
| `sections.policy-note`    | title, description                                                                    |
| `sections.related-cta`    | local `href`, label, description                                                      |

`article.blocks` and `about.blocks` allow media, quote, rich text, slider. `global.defaultSeo` is a non-repeatable SEO component. Preserve component names and dynamic-zone discriminators as API contracts.

## Site CMS publishing

- Home, Shipping, Return, and FAQ use Strapi draft/publish. Storefront reads are published-only; publishing a Home Page must not expose an unpublished related FAQ. Test that relation explicitly after rollout.
- Home has the sole storefront FAQ relation (`home-page.faqs`); do not create a separate storefront FAQ feed. Sort its published FAQ relation by `sortOrder`.
- Policy `steps` and `sections.policy-content.items` are JSON string arrays. Consumers must validate their shape and fall back on malformed values. Policy text is plain text/Markdown only; raw HTML stays disabled.
- Policy CTAs are explicit local links, not page relations or navigation ownership. These schemas contain no products, categories, prices, carts, checkout, shipping operations, payments, orders, customers, inventory, or fulfillment.

## Blog publishing

- Publish only complete articles: a category and at least one Markdown/block section are required. `publishedAt` is Strapi's publication field; never add a duplicate date field.
- Article URLs use the globally unique article UID (`/blog/[slug]`), so moving an article between categories does not change its URL.
- Keep categories flat and non-draft. `featured` is editorial-only; storefronts must not infer feature/popularity from other fields.
- `viewCount` is an approximate detail-page popularity metric. It is written only by the controlled endpoint, never by public Article updates; existing records need a safe `0` backfill before enforcing requiredness in production.
- Markdown in `shared.rich-text.body` is content, not trusted HTML. Consumers must disable raw HTML and render only supported Markdown/block types.
- Use `seo.noIndex` for pages that must be excluded from indexing. SEO is optional on article/category records; consumers provide data-backed fallbacks.

## Change rules

- Document schema/relation/component, publishing, localization, validation, or consumer-contract changes here and in [API](../api/README.md) when response shape changes.
- Test existing records and seed data before required-field, UID, relation, or component changes. This blog change makes existing article/category fields required: audit and backfill a safe database copy before deployment, then retain a backup for rollback. See [database safety](../database/README.md).
- The Site CMS models are additive. New FAQ requiredness is safe only after a safe-copy audit confirms that no legacy records exist; do not add a Dynamic Zone/page builder or make further fields required without the database process below.
