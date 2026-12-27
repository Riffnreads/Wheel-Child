# Wheel Child — development handoff

Deployment 286 is the shared happiness synchronization build, approved for test-site publication. Develop and test in `index(1).html`. Preserve the older live prototype `index.html` until the owner explicitly approves promotion of a finished build.

## Current development baseline

- Pre-merge test build `ce4f8de` includes the eight-file extraction and four Stage 3 mobile framing adjustments documented in `MODULARIZATION.md`. Verify hosted delivery and signed-in care, evolution, reopen and save behavior separately. Deployment 286 is reserved for shared happiness synchronization (owner-corrected numbering).

- Revision `cf80afb5` contains the Deployment 283 Otter recovery change. All 44 inline scripts passed syntax checks and the offline sign-in screen loaded. Gameplay and live persistence remain unverified.
- Deployment 283 intended to restore an already-evolved companion's attained stage, without another evolution action or duplicate reward, and prevent regression from care activities or happiness decay.
- Use a Solo Adventure fixture with a Tide Otter at Stage 2 and progress 2/4. Pet, play, feed, return to the menu and reopen. Verify retained stage and progress plus normal XP, tokens and happiness. Other species still need lifecycle testing.
- Latest documented site: https://riffnreads.github.io/Wheel-Child/index%281%29.html
- Follow `AGENTS.md` for selective delegation and zero additional costs. Group coherent changes that can be implemented and verified together. Split risky or complex work when necessary and keep deployment numbers sequential.

## Deployment 286 (approved for test-site publication)

- Baseline: `main` at `02fd675`; the hosted HTML and all eight extracted files matched that revision. The approved Guardian artwork/framing remains unchanged.
- Reproduced the reported 93% host / 100% joined-reader mismatch with the actual startup, restore and shared publisher functions against mocked storage/Firestore. Classic startup applied elapsed decay, then the account module restored the older saved value before the publisher read it. Reward XP was unchanged.
- Candidate: reconcile the active hosted companion's happiness and timestamp after the authoritative account restore, keep its active creature record consistent, and gate automatic/manual companion publishing until that host's account has hydrated. Retain existing decay/care rates, shared document schema, XP, tokens, permission boundaries and unchanged-snapshot write deduplication. No rules changes.
- Local check: `node tools/check_shared_happiness.cjs` uses independent host and joined-reader contexts and production functions; verifies automatic 93% convergence, XP, unrelated saved data, no double decay on re-selection, retry, deduplication and non-host/account exclusions. All 44 script syntax checks passed; the offline sign-in smoke comparison against `02fd675` at 1280px and 390px matched. Signed-in care/reopen, shared sync and real Firebase permissions are not yet verified. Chris approved test-site publication as Deployment 286; confirm the GitHub Pages release and signed-in regression separately.

## Approved direction and next deployments

| Number | Scope | Exit criteria / notes |
|---|---|---|
| 283 | Companion evolution regression | Confirm the test Otter returns to Stage 2 and stays there after care/reopen; preserve earned values and other Solo Adventures. Verify actual installed build first. |
| 286 | Shared happiness synchronization | Host and joined account have the same happiness value without Refresh; no regression to currently working Reward XP synchronization; no change to decay/recovery mechanics. |
| 287 | Shared companion care | Authorized readers' pet/feed/play actions affect the one shared companion, respecting cooldowns, permissions and efficient database access. Verify both accounts observe consistent state; do not create divergent personal snapshots. |
| 288 | Invitation notifications | Invitation notification badges and related invitation behavior. Refine scope using the existing code and owner feedback. |
| 289 | Reader removal and permissions | Reader removal, leaving shared adventures, and role-appropriate access. Preserve unrelated personal adventures and verify denied operations. |
| 290+ | Buddy Wheel, Bookshelf, individual progress, and remaining Hub functionality | Build on shared state and the existing UI. Group work by verifiable outcomes. |

### Deployment 286 investigation baseline

Last concrete report: host showed 93% happiness and joined reader showed 100%. Reward XP on both accounts matched. A previous update added automatic publishing instead of a manual Refresh button; the host had to have the adventure open to publish changed companion stats. The prior assistant suspected the locally applied happiness decay was not being published or read consistently. This is a hypothesis, not a verified code finding.

Read-only first pass:
1. Confirm the baseline file, branch, commit, and any local modifications; inspect current synchronization implementation.
2. Trace where the host derives and publishes happiness and where the joined reader reads/renders it. Compare with working Reward XP.
3. Identify the smallest fix and design a two-role regression test using local fixtures (host at 93, joined at 100 initially, verify convergence). Verify no manual refresh is required and that both accounts share the same authoritative value. Do not alter decay/recovery parameters.
4. Confirm the plan would preserve the Solo Otter regression checks, unchanged reward XP, role permissions, and existing data. Verify Firebase writes only occur when necessary and avoid independent decay calculations on joined accounts that cause drift.
5. Do not edit, write Firebase data, push, or deploy until the owner reviews the initial investigation and baseline. Subsequent approved implementation should be completed and tested.

## UI and feature decisions to preserve

- Hosted and joined adventures use the same adventure card and Buddy Adventure Hub UI, with role-appropriate actions rather than two different experiences.
- The companion should be shared, with consistent level/XP, happiness, stage, artwork and stats. Remove manual synchronization steps where safe.
- In Buddy Reads, the host and authorized admins manage the wheel/book list and spin; regular members view the list and update their own reading progress. The bookshelf is scoped to the adventure and history auto-populates at completion. A future shared progress display compares reader percentages for the same book.
- Optional audiobook tracking is approved in principle, not fully specified: total duration and current hours/minutes instead of pages, progress by percentage across formats; reward XP based on content progressed rather than speed. Conversion, cooldown, playback limits, format-switching and Firebase implications must be designed after existing mechanics are reviewed.
- Professor Otto is the tutorial mascot. Approved Main Menu/Solo Hub tutorial behavior and layout should be preserved; offer on first entry to new and existing readers after deployment, repeat on later sessions until explicitly dismissed with 'Don't show again', allow settings to toggle. Buddy Hub tutorial waits until the hub overhaul.
- Preserve current desktop/mobile assets and layout. Future companion cosmetic direction: hats, glasses, glows/auras/effects; do not implement additional body accessories as a side effect of unrelated work.
- Deferred: complete the other creatures' evolution artwork, milestones and balancing after the Buddy Read experience works. Do not launch a whole-app refactor now.

## Later maintenance improvement

Once the current Buddy Read milestones are stable, propose an incremental refactor: first record a reliable regression baseline, then extract small cohesive modules (e.g. companion display, evolution, buddy synchronization, wheel, bookshelf, tutorial) in independently testable changes preserving entry points and behavior. Keep each change reviewable. Do not add hosting costs or alter permissions to support the refactor.

## Future ideas after Buddy Read priorities

- Expand the mobile companion preview beneath the selected row with a Start button. Keep tap and hover reactions visual only.
- Pilot 2D sprites using existing Otter Pup idle, wag and blink PNGs with a fixed canvas and ground anchor. Keep cosmetics on separate layers.
