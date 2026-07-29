# Good-Spine Rubric Review

**Verdict: REVISE BEFORE HANDOFF.** The spine has a strong paradigm, correct brownfield boundaries, complete capability traceability, and clean mechanics, but it does not yet fix all edge-contract divergence points required by CAP-3, CAP-5, and CAP-6. One Deferred item also postpones behavior the spec already makes mandatory.

## Inputs and checks

- Reviewed `../ARCHITECTURE-SPINE.md`.
- Reconciled `../../../../specs/spec-unified-same-origin-api-routing/SPEC.md` and `routing-contract.md`.
- Ran the canonical `lint_spine.py` directly with Python 3 because `uv` is unavailable: **pass**, 0 findings.
- Brownfield spot-checks confirmed the existing single Axios client/service layer, server-only Strapi boundary, six legacy Next handlers, split MinIO public/S3 settings, and pinned package/runtime versions.
- Version pins match the repository manifests, lockfile, and local Node runtime: Next.js 15.5.20, Medusa 2.16.0, Strapi 5.46.1, Axios 1.18.0, Node.js 24.13.0. Registry checks show newer upstream releases, but this is a brownfield architecture and the listed versions correctly ratify the installed baseline rather than silently require upgrades.

## Findings

### Critical — Required production proxy behavior is deferred

**Evidence:** CAP-3 requires development rewrites and the production edge to preserve paths, queries, methods, bodies, statuses, cookies, authorization, and media validators/ranges (`SPEC.md:25-27`). The routing contract further binds cookie/authorization forwarding and `Set-Cookie` handling (`routing-contract.md:38-43`). AD-6 only fixes ownership and syntax validation (`ARCHITECTURE-SPINE.md:56-60`), while Deferred postpones production “headers, body limits, timeouts, buffering, caching” wholesale (`ARCHITECTURE-SPINE.md:125-129`).

**Why this fails the rubric:** Header/cookie forwarding and request/response preservation are not proxy-specific syntax choices; they are cross-environment behavioral invariants. Deferring them lets two edge implementations satisfy AD-6 while behaving incompatibly and can break authentication, mutations, uploads, redirects, and media delivery. It also leaves a spec capability uncovered despite the capability map claiming AD-1/5/6 govern CAP-3.

**Disposition:** **Discuss, then autofix.** Keep the concrete proxy product, directive syntax, numeric limits, and reload command deferred. Add an enforceable AD-6 rule that development and production preserve the CAP-3 HTTP contract, including `Cookie`, `Authorization`, and upstream `Set-Cookie`, without adding an internal cookie `Domain`. Treat the absent production-edge repository as a release blocker for implementation/validation, not as permission to defer required behavior.

### High — `/api/content/*` has no bounded public safety contract

**Evidence:** AD-1 assigns the entire prefix to “Strapi REST” (`ARCHITECTURE-SPINE.md:26-30`). AD-4 protects the existing blog path by requiring mapped, published data through `/api/app/blog/*`, but only says `/api/content/*` does not *imply* bypass permission (`ARCHITECTURE-SPINE.md:44-48`). The spec calls this namespace “raw browser-safe content” and forbids exposing drafts, private content, Strapi Admin, and public write/author endpoints (`SPEC.md:19-21`, `47-51`).

**Why this fails the rubric:** “Does not imply permission” is not enforceable. Two lower-level implementations can disagree about allowed Strapi resources, verbs, public-role checks, or whether generic REST forwarding is acceptable. One can expose unsafe raw shapes while still conforming literally to AD-1 and AD-4.

**Disposition:** **Discuss.** Either bind `/api/content/*` to an explicit read-only allowlist plus verified Strapi public permissions/response safety, or remove/defer the raw namespace until a concrete browser-safe consumer and permission contract exist. Existing blog clients must remain on the mapped `/api/app/blog/*` boundary.

### High — Public media routes are not explicitly read-only or HTTP-semantic preserving

**Evidence:** AD-5 fixes bucket identity and separates S3/signed operations (`ARCHITECTURE-SPINE.md:50-54`) but does not restrict public media verbs or require response semantics. The routing contract requires anonymous GET/HEAD only and preservation of content type, `ETag`, `Last-Modified`, conditional requests, and ranges (`routing-contract.md:45-51`). CAP-3 likewise requires media validators/ranges (`SPEC.md:25-27`).

**Why this fails the rubric:** Fixed buckets prevent target selection but do not prevent `PUT`, `DELETE`, or accidental loss of cache/range behavior. Implementers can diverge on a security- and compatibility-sensitive boundary while satisfying the present rule.

**Disposition:** **Autofix.** Extend AD-5 so `/media/{commerce|content}` accepts only anonymous GET/HEAD, preserves query strings and media validators/range semantics, and rejects every write/admin/S3 operation at the public route.

### Medium — Compatibility handlers are defined by an ambiguous set

**Evidence:** AD-7 says “Old Next API paths remain compatibility handlers until consumers are audited” (`ARCHITECTURE-SPINE.md:62-66`). The routing contract identifies five blog handlers plus `/api/strapi/revalidate` and requires old paths to remain compatibility handlers (`routing-contract.md:19-20`), while the spec explicitly names blog, view-count, and Strapi webhook behavior (`SPEC.md:28-30`).

**Why this fails the rubric:** “Old Next API paths” can be read as every current Next route, only browser-called routes, or only registered integrations. Different implementers can migrate/re-export different sets. The retirement trigger is useful, but the governed inventory is not fixed in the spine.

**Disposition:** **Autofix.** Bind the current compatibility set by named route families or a stable inventory reference: all five `/api/blog/*` handlers and `/api/strapi/revalidate`, with canonical `/api/app/*` handlers and legacy paths re-exporting the same implementation. Keep payment/wallet callbacks unchanged and outside this namespace migration.

## Checklist result

| Good-spine criterion | Result | Notes |
| --- | --- | --- |
| Fixes all real divergence points for the level below | **Fail** | Production proxy semantics, raw content exposure, media verbs/semantics, and compatibility inventory remain variable. |
| Every AD Rule is enforceable and prevents its stated divergence | **Partial** | AD-1/2/3/5/6 are mostly crisp; AD-4’s “never implies permission” and AD-7’s unnamed legacy set are not independently testable. |
| Nothing Deferred can let two units diverge | **Fail** | Deferred production headers/buffering/caching includes mandatory HTTP behavior, not only provider-specific mechanics. |
| Named technology is verified-current | **Pass for brownfield baseline** | Pins match manifests/lockfile/runtime. Newer upstream releases exist; no upgrade is implied by this feature spine. |
| Ratifies rather than contradicts brownfield code | **Pass** | The paradigm and boundaries align with the inspected Axios, SDK/data, Strapi, Next-handler, cookie, and MinIO patterns. |
| Covers every driving-spec capability | **Partial** | All CAP IDs are mapped, but CAP-3’s preservation semantics and parts of CAP-5/6 are not carried into enforceable AD rules. |
| Does not weaken an inherited parent spine | **N/A** | No parent spine is declared. |
| Every owned dimension is decided, deferred, or open | **Pass with blocker** | Development/production ownership, service boundaries, state/auth, compatibility, validation, and operations are represented. The production implementation is correctly open because its repository is absent, but required behavior must not be deferred with its syntax. |

## Strengths retained

- The named “edge gateway with explicit client/server ports” paradigm carries the core browser/server/edge model cleanly.
- Namespace ownership, server-only internal origins, one commerce service layer, server-owned Strapi mapping, signed-URL immutability, and production edge ownership are appropriate non-obvious invariants.
- The capability map covers CAP-1 through CAP-6, and the structural seed stays lean.
- The production-edge repository gap has a valid revisit condition; only the behavioral portion of that deferral needs promotion into an invariant.
