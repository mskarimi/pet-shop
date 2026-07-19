# Content Model

Schemas in `src/api/*/content-types/*/schema.json` and `src/components/shared/*.json` are canonical. No localization plugin/options are configured.

## Types

| Type | Kind | Contract |
| --- | --- | --- |
| `article` | collection | Draft/publish. `title`, max-80 `description`, title-derived `slug`, optional `cover`, one author/category, `blocks`. |
| `author` | collection | `name`, `email`, optional `avatar`; inverse articles. |
| `category` | collection | `name`, `slug`, `description`; inverse articles. |
| `global` | single | Required `siteName`, `siteDescription`; optional favicon and `defaultSeo`. |
| `about` | single | `title`, `blocks`. |

`article.author` and `article.category` are many-to-one; inverse relations are `author.articles` and `category.articles`. There are no explicit unique fields beyond UID constraints. UIDs are identifiers: do not change a generated slug without checking consumers and seeded data.

## Components

| Component | Fields |
| --- | --- |
| `shared.media` | one image/file/video |
| `shared.quote` | title, body |
| `shared.rich-text` | rich-text body |
| `shared.slider` | optional multiple images |
| `shared.seo` | required meta title/description; optional share image |

`article.blocks` and `about.blocks` allow media, quote, rich text, slider. `global.defaultSeo` is a non-repeatable SEO component. Preserve component names and dynamic-zone discriminators as API contracts.

## Change rules

- Document schema/relation/component, publishing, localization, validation, or consumer-contract changes here and in [API](../api/README.md) when response shape changes.
- Test existing records and seed data before required-field, UID, relation, or component changes. See [database safety](../database/README.md).
