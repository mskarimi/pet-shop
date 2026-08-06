---
title: 'Service rebuild wrappers'
type: 'chore'
created: '2026-08-06'
status: 'done'
route: 'one-shot'
---

# Service rebuild wrappers

## Intent

**Problem:** Operators should be able to invoke a dedicated rebuild command for each application-facing production service without repeating the service name.

**Approach:** Add four executable, strict-Bash wrappers that delegate to `rebuild-app.sh` with their fixed service names and forward optional arguments unchanged, retaining its centralized validation, health, rollback, and cleanup controls.

## Suggested Review Order

**Delegation entry points**

- Fixes the backend target while forwarding all approved options safely.
  [`rebuild-backend.sh:1`](../../docker/deployment/rebuild-backend.sh#L1)

- Applies the same thin wrapper pattern to CMS, storefront, and Nginx.
  [`rebuild-cms.sh:1`](../../docker/deployment/rebuild-cms.sh#L1)
  [`rebuild-storefront.sh:1`](../../docker/deployment/rebuild-storefront.sh#L1)
  [`rebuild-nginx.sh:1`](../../docker/deployment/rebuild-nginx.sh#L1)
