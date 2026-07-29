# Reality Check — Same-Origin Routing Spine

## Verdict

**Revisions required; not implementation-ready.** The pinned application versions and broad browser/server separation fit the repository, but CAP-3 cannot be claimed or released without the production edge configuration. The spine also treats relative provider-generated media URLs as a settled fit without covering Medusa/Strapi admin-origin behavior or distinguishing documented support from implementation detail.

## Findings

### High — Production routing is an unverified external dependency

AD-6 binds CAP-3 while the repository contains no Nginx, Caddy, Traefik, ingress, compose, or other production proxy artifact. Consequently none of route precedence, prefix stripping, method/body streaming, `Cookie`/`Authorization`/`Set-Cookie`, redirects, body limits, conditional requests, ranges, cache policy, or native syntax validation is currently provable. Deferring those items permits incompatible implementations of the capability AD-6 claims to govern.

**Disposition:** Treat production routing as a blocking open question/explicit external deliverable, not merely deferred operational syntax. Require the real proxy path, owner, deployment target, and native validation command before CAP-3 can pass.

Evidence: repository file inventory; `SPEC.md` already records the missing proxy as an open question. Next 15 does support external rewrites as a URL proxy, wildcard path substitution, and query handling, but its documentation does not establish every end-to-end preservation property claimed by CAP-3: [Next.js 15 rewrites](https://nextjs.org/docs/15/app/api-reference/config/next-config-js/rewrites).

### High — Relative `file_url` / `baseUrl` is not a fully established cross-application contract

Medusa 2.16's installed S3 provider constructs uploaded file URLs by string concatenation (`${file_url}/${encodedKey}`), so `/media/commerce` works in that exact implementation. However, official Medusa documentation describes `file_url` as the bucket's absolute public base URL; relative same-origin output is therefore an implementation-supported behavior, not a documented provider contract. It affects new uploads only and does not migrate persisted URLs.

Strapi 5.46.1's installed AWS-S3 provider likewise concatenates `baseUrl` and the object key, but its official package guidance frames `baseUrl` as a CDN/custom-domain URL. A relative `/media/content` URL resolves against whichever origin renders Strapi Admin/Media Library; the spine does not prove that origin owns the storefront media namespace. This can break CMS media previews even while storefront rendering works.

**Disposition:** Add explicit provider/admin probes and choose one verified contract: an absolute public edge origin normalized to relative paths at the storefront boundary, or guaranteed shared-origin routing for each admin surface. Keep S3 endpoints, credentials, presigned URLs, and existing stored URLs independent.

Evidence: `apps/backend/medusa-config.ts`, installed `@medusajs/file-s3@2.16.0` service, `apps/cms/config/plugins.ts`, installed `@strapi/provider-upload-aws-s3@5.46.1`, and [Medusa S3 provider documentation](https://docs.medusajs.com/resources/infrastructure-modules/file/s3).

### High — AD-3 does not inventory every current commerce transport

The repository has one Axios instance, but server commerce also uses a Medusa SDK singleton and a direct `fetch(new URL(...))` in `apps/storefront/src/lib/data/regions.ts`; all currently read `NEXT_PUBLIC_MEDUSA_BACKEND_URL`. AD-3 names Axios and the SDK but omits the direct-fetch wrapper, so an implementation following only the rule can leave a public/internal-origin leak or divergent validation behavior.

**Disposition:** Bind every commerce transport/caller to the resolver contract, explicitly including `src/lib/data/regions.ts`, or consolidate that fetch through an already-governed server port.

### Medium — Next development rewrites are feasible but absent and under-specified

`apps/storefront/next.config.js` currently has no rewrites. Next 15.5.20 officially supports external rewrites, and phase-based config can make them development-only. That verifies feasibility, not current reality. Focused integration probes are still needed for non-GET bodies, multipart/binary requests, redirects, cookies, and MinIO `HEAD`/range/validator behavior; configuration-shape tests alone are insufficient.

**Disposition:** Keep this as prospective seed, state that it is unimplemented, and require live upstream probes for the preservation properties.

### Medium — Node 24.13.0 is a local observation, not a repository runtime pin

The review shell is Node `v24.13.0`, and it satisfies the repository engines (`>=20`) plus Strapi's `>=20 <=24.x.x`. The repository does not pin 24.13.0 through `.nvmrc`, `.node-version`, a container image, or an exact `engines.node`, so the Stack label “validation runtime” is accurate only for this review session and says nothing about CI or production. Node 24.13.0 is a real release, while 24.x has newer patch releases: [Node 24.13.0 archive](https://nodejs.org/en/download/archive/v24.13.0).

**Disposition:** Record it as “review shell” or add a real runtime pin outside this review.

## Technology and fit matrix

| Claim | Repository / official-doc result |
| --- | --- |
| Next.js 15.5.20 | Exact manifest, lockfile, and installed version. External rewrites are officially supported. No rewrite implementation exists yet. |
| Medusa 2.16.0 | Exact manifest, lockfile, and installed version. Official MinIO guidance matches `endpoint` plus `additional_client_config.forcePathStyle: true`. Relative `file_url` is not documented as the supported public-base shape. |
| Strapi 5.46.1 | Exact manifest, lockfile, and installed version. Official AWS-S3 provider is installed and current config shape matches its package implementation. Relative `baseUrl` and cross-origin Admin preview remain unproven. |
| Axios 1.18.0 | Manifest range resolves to exact 1.18.0 in lockfile/install. Existing timeout, credentials, serializer, locale, publishable key, and error interceptor support AD-3's preservation goal. |
| Node.js 24.13.0 | Actual review-shell version and engine-compatible; not pinned by the repository. |
| MinIO / production edge | S3-compatible configuration exists for Medusa and Strapi, but no MinIO deployment version/config or production edge implementation exists in the repository. |

## Confirmed repository alignment

- Server-only Strapi fetching, published-only queries, boundary mapping, optional token, and mapped `/api/blog/*` handlers support AD-4.
- Medusa and Strapi already use separate public URL and S3 API endpoint variables, supporting AD-5's separation principle.
- Next owns host-only HTTP-only strict cookies and converts the JWT to bearer headers on server calls, supporting the authentication convention.
- No OpenAPI route or backend business-workflow change is implied by the spine.
- Deterministic spine lint passed with zero findings. The prescribed `uv` launcher was unavailable, so the same linter was run directly with Python 3.

## Unsupported or prospective assertions to label clearly

- `/api/commerce`, `/api/content`, `/api/app`, and `/media/*` do not yet exist as a unified routing implementation.
- `src/lib/media`, `src/app/api/app`, typed runtime resolvers, and development rewrites are structural proposals, not current paths.
- `[ADOPTED]` on AD-1 and AD-2 reflects a planning decision, not brownfield implementation; `sources: []` provides no adoption evidence.
- The “actual deployed edge” and its ability to satisfy CAP-3 remain unknown.

