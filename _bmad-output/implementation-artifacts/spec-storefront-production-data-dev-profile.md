---
title: 'Connect storefront development to production data'
type: 'chore'
created: '2026-08-11'
status: 'done'
route: 'one-shot'
---

# Connect storefront development to production data

## Intent

**Problem:** The local production-data profile sent server-side Medusa and Strapi requests to the storefront domain, so those requests could not reach the deployed application services.

**Approach:** Point the profile to the deployed Medusa panel and Strapi CMS origins, while retaining the localhost storefront address and production media origin.

## Suggested Review Order

- The profile separates local UI hosting from the deployed service origins.
  [`.env.local.pro:5`](../../apps/storefront/.env.local.pro#L5)

- The canonical public Strapi media base normalizes production content URLs.
  [`.env.local.pro:33`](../../apps/storefront/.env.local.pro#L33)
