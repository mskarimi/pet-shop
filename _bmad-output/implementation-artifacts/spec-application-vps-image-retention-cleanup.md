---
title: 'Application VPS bounded Docker image retention'
type: 'chore'
created: '2026-08-09'
status: 'done'
review_loop_iteration: 0
baseline_commit: 'f69679f5d4bd309b7a1da1a060a8e87edce11f1e'
context:
  - '{project-root}/AGENTS.md'
  - '{project-root}/docs/deployment/policy.md'
  - '{project-root}/docs/deployment/application-vps.md'
  - '{project-root}/docs/deployment/docker.md'
  - '{project-root}/README.md'
  - '{project-root}/docker/scripts/clean.sh'
  - '{project-root}/compose.production.yml'
---

<frozen-after-approval reason="human-owned intent — do not modify unless human renegotiates">

## Intent

**Problem:** The Application VPS retains every historical `source-*` application image indefinitely, consuming disk and obscuring which release is usable for rollback.

**Approach:** Amend the existing deployment/cleanup contract and its canonical cleanup entry point to retain the dynamically discovered current successful release plus exactly one immediately previous coherent successful release. On the Application VPS, prove the rollback generation from deployment records and remove only exact obsolete, unreferenced application images.

## Boundaries & Constraints

**Always:** Apply one retention rule to `backend`, `backend-migration`, `cms`, and `storefront`: current successful release plus one immediately previous coherent successful release. Determine tags from rendered current Compose/runtime state, Docker image creation metadata, container references (including stopped containers), and deployment/Git records—not lexicographic order. Keep current `source-6d07ce7bd8e9`, its stopped successful migration container, `nginx:1.27.5-alpine`, `minio/mc:RELEASE.2025-03-12T17-29-24Z`, and `certbot/certbot:latest`. Use exact IDs/references and fail closed when provenance is incomplete.

**Ask First:** If no immediately previous coherent successful release can be proven; if a candidate image/container is referenced by any container; or if an operator requests removing a utility image, BuildKit cache, volume, network, or Infrastructure state.

**Never:** Deploy, build, pull, stop/restart/recreate production services, invoke Compose rollout commands, touch Infrastructure VPS, delete volumes/networks, use Docker prune, delete an image by wildcard, or retain unlimited historical commit-tagged releases.

## I/O & Edge-Case Matrix

| Scenario | Input / State | Expected Output / Behavior | Error Handling |
|----------|---------------|----------------------------|----------------|
| Coherent predecessor | Four matching application images with deployment evidence before current | Retain the one predecessor generation | Report selected tag and evidence |
| Migration-only historical tag | No matching retained tag and no container/deployment reference | Remove the exact image ID | Stop on Docker reference/removal failure |
| Candidate container reference | Running or stopped container points to candidate image | Preserve it unless the container is proven stale and explicitly removed first | Classify as KEEP/UNCERTAIN |
| Incomplete provenance | No coherent predecessor can be established | Remove no historical release images | Report evidence gap |

</frozen-after-approval>

## Active Implementation Constraints

- Affected applications: deployment operations only; no storefront, backend, or CMS source scope changes.
- Instructions reviewed: `AGENTS.md` and `_bmad/custom/project-rule-enforcement.md`; deployment maintenance must preserve two-VPS isolation and use the existing canonical mechanism.
- Documentation reviewed: `README.md` (canonical operator guide) and `docs/deployment/{policy,application-vps,docker}.md`; provenance-only exact cleanup, no broad prune, no UFW mutation.
- Architecture and local patterns: `scripts/deploy/application/remote-deploy.sh` derives runtime `IMAGE_TAG`; `compose.production.yml` defines all four image families; `docker/scripts/clean.sh` is the existing cleanup entry point and must remain fail-safe.
- Implementation constraints: dynamically derive current and predecessor tags; use Docker `inspect` exact container/image IDs before each mutation; do not output runtime secrets.
- Validation and documentation updates: Bash syntax, static policy checks, remote read-only inventory before/after, and `git diff --check`.

## Code Map

- `docker/scripts/clean.sh` -- canonical cleanup entry point; extend it with a bounded, explicit image-retention mode rather than adding a parallel script.
- `docs/deployment/policy.md` -- controlling provenance and retention invariant.
- `docs/deployment/application-vps.md` -- Application rollback/release-record evidence and operator procedure.
- `docs/deployment/docker.md` -- cleanup command contract, exact deletion and failure semantics.
- `README.md` -- canonical Application-VPS operator invocation and maintenance procedure.
- `scripts/deploy/application/remote-deploy.sh` -- source of dynamic current runtime tag and protected deployment records.
- `compose.production.yml` -- canonical services/image families used to validate coherent releases.

## Tasks & Acceptance

**Execution:**

- [x] `docs/deployment/{policy,application-vps,docker}.md` -- replace unlimited previous-tag wording with current plus one previous coherent-successful release, dynamic provenance requirements, and exact-ID cleanup restrictions.
- [x] `docker/scripts/clean.sh` -- preserve its stopped-container behavior and rejected aggressive mode; add a documented, deterministic bounded-retention mode that discovers current/previous tags, verifies all container references, and removes only exact approved obsolete application images.
- [x] Application VPS -- identify `source-ec9e75e00242` as the predecessor only if deployment records confirm it is the latest coherent full image generation before current; remove exact unreferenced older image IDs and any separately proven stale stopped containers.
- [x] Application VPS -- capture before/after Docker usage and verify production containers and retained utility images without a deployment.
- [ ] README / operator documentation -- before changing the cleanup execution contract, locate the canonical deployment-maintenance guide (prefer the existing `README.md`; do not create a duplicate guide). Update it if, and only if, the validated fix changes the `cleanup.sh` command, required environment variables, `PETSHOP_RUNTIME_ENV_FILE` handling, `sudo`/`bash` requirement, working directory, supported flags, image-retention or dry-run behavior, release-provenance/rollback semantics, or prerequisites. Remove obsolete commands.
- [ ] README / operator documentation -- document the exact validated `--image-retention` command, including `cd /opt/pet-shop-application/repository` when required, and explain the purpose—but never contents—of `PETSHOP_RUNTIME_ENV_FILE=/opt/pet-shop-application/runtime/.env.runtime`. Document other cleanup modes only when they are already supported by the intended operator interface.
- [ ] README / operator documentation -- if direct execution remains supported, ensure the executable bit for `scripts/deploy/application/maintenance/cleanup.sh` is tracked in Git; do not prescribe recurring `chmod +x`. If the deliberate supported interface is `bash ./scripts/deploy/application/maintenance/cleanup.sh`, document that exact interface instead.
- [ ] Application VPS -- follow the README verbatim from the stated working directory, using the documented command against the actual Application VPS. Verify it reaches image-retention cleanup, does not falsely block on `[BLOCKED] BACKEND current/rollback release provenance` when actual release state is valid, preserves protected current/rollback images, and removes only eligible images. If the server state is intentionally invalid, verify fail-closed behavior and document the prerequisite/state that must be corrected.

**Acceptance Criteria:**

- Given a successful current release and a coherent predecessor, when bounded cleanup runs, then exactly those two tags remain across all four application image families and all older unreferenced generations are candidates.
- Given a migration-only historical image, when it has no container/deployment/retained-generation reference, then the cleanup removes its exact image ID without broad pruning.
- Given any referenced candidate image, when cleanup evaluates it, then it is preserved and cleanup reports the reason.
- Given uncertain predecessor provenance, when cleanup evaluates the release set, then it performs no historical-release image removal.
- Given cleanup completes, when Docker state is inspected, then backend, CMS, storefront, and Nginx remain healthy/running; current migration, MinIO client, and Certbot remain available.
- Given the cleanup interface changes, when the task is completed, then the canonical README contains only the exact command successfully validated on the Application VPS, along with its working directory, runtime-environment purpose, prerequisites, and semantics.

## Spec Change Log

- 2026-08-11 — Added README/operator-documentation discovery, accuracy, executable-permission, and verbatim Application-VPS validation requirements. Final BMAD report must state whether invocation changed; exact final command; README/documentation files modified; executable-bit change; required runtime variables and working directory; whether `sudo` is required; and whether the README command was copied and successfully validated on the Application VPS.

## Design Notes

Remote evidence currently identifies `source-ec9e75e00242` as the candidate predecessor: it is the latest tag before the current runtime tag with all four application image families, created during the previous staged deployment. Intermediate `81a1…` has no corresponding images, while `844546…` is CMS-only; neither is a coherent rollback generation. The implementation must re-establish this dynamically and refuse deletion if that evidence changes.

## Verification

**Commands:**

- `bash -n docker/scripts/clean.sh` -- expected: syntax success.
- `docker ps -a --no-trunc`, `docker image inspect`, and current rendered Compose images on Application VPS -- expected: exact reference proof before mutation.
- `docker ps`, `docker ps -a`, `docker image ls`, `docker system df` on Application VPS -- expected: retained releases/utilities present and services unchanged after cleanup.
- `git diff --check` -- expected: no whitespace errors.

## Suggested Review Order

**Bounded cleanup contract**

- Derives retained releases, locks against deployment, and deletes only exact safe image IDs.
  [`clean.sh:69`](../../docker/scripts/clean.sh#L69)

- Records release provenance only after final production validation succeeds.
  [`remote-deploy.sh:250`](../../scripts/deploy/application/remote-deploy.sh#L250)

**Policy and operation**

- Establishes the current-plus-one rollback invariant and prohibited cleanup operations.
  [`policy.md:37`](../../docs/deployment/policy.md#L37)

- Documents the Application VPS release record and cleanup command contract.
  [`application-vps.md:42`](../../docs/deployment/application-vps.md#L42)

- Defines explicit retention-mode behavior and BuildKit exclusion.
  [`docker.md:33`](../../docs/deployment/docker.md#L33)
