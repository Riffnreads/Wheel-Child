# Wardrobe cutover review

The wardrobe candidate is based on Deployment 298. This is a local emulator review and dry run. The public prototype, production Firestore rules and player data remain unchanged.

## New adventures and companions

- New Solo adventures can register a zero-opening wallet and their initial companion. Each added companion receives a distinct protected reward source. The active companion determines which source accrues. Returning to a companion restores its existing source, reward bar and cooldowns.
- New Buddy Reads reserve a host slot and create their zero-opening wallet with the group. The host uses the shared care and reading ledgers while alone. Invite acceptance changes membership without resetting the wallet or reward sources. Approved members can care and track their own reading. The group host retains cosmetics spending and equipment authority.
- Retirement preserves Solo rewards and receipts. Buddy ownership transfer keeps the adventure wallet and its history. A source previously registered under the same identity cannot initialize again with new funds or erase past marks. Creation retains the 10-Solo and 20-Buddy adventure limits. The Buddy limit reserves slots for adventures created by that account. Transfers retain their established behavior, and an inherited adventure does not occupy a new creator slot.
- Purchases require both an open wallet and an explicit owner-controlled `purchases: true` setting. Wallet enrollment and protected accrual can run with spending closed. There is one immutable receipt per wallet and product, a fixed price, and one permanent account entitlement per reader and product. A purchase with a mixed owned/unowned roster leaves prior entitlements unchanged. A reader who already owns an item cannot spend again for it from a different wallet. The purchase records the current accepted roster. A later reader can see equipped cosmetics in the shared adventure and keeps their own independently purchased entitlements. They receive no retroactive grant.

## Scoped opening balances

1. Keep purchases disabled. List the specific account and group scopes the owner authorizes for reconciliation. Use authorized Firestore IAM and direct document reads on only the relevant `users/{uid}/adventures/main`, listed group and active companion pointer, and known per-creature care and reading-reward records. Note exact Firestore `updateTime` or confirmed absence. Compare the last synced save and local/offline records with the authoritative group checkpoint. Resolve differences privately before opening that scope.
2. For each legacy adventure, record its actual token opening once and one reward-bar/cooldown checkpoint per creature. Keep old provenance explicitly grandfathered. Review already paid Solo milestones, including parked and reread titles, to prevent duplicate rewards. For Buddy Reads retain the last verified care and reading cursor for each creature. Keep new wallet enrollment disabled while reviewed historical scopes are being imported.
3. Run `node tools/wardrobe/plan-opening.cjs /path/to/private-reviewed-opening.json` locally. It is an offline validator and dry run. Review the exact documents, balances, milestones, expected versions, confirmed absent ledgers and create-only operations. A scope with unresolved data fails review. Version checks and creates must go in one Firestore Commit under separate owner authorization. Abort and re-review the whole affected scope if any input changed. The existing source documents are read-only throughout.
4. Use the same planner with a reviewed object containing `uid`, `reviewed` and `observed` to seed capacity for grandfathered adventures. Verify the exact protected wallet versions and capacity version. Stop on a capacity conflict or limit. Test new creation, retained balances and protected accrual on reviewed openings before any decision to enable purchases.
5. Before approval, settle pending actions and ask players to sync and reopen current test-build tabs at the cutover. Old tabs may still update their compatible saves. They cannot accrue protected spendable rewards through the old client. A source version that changes during the opening commit fails atomically. Activity still pending after cutover should be reviewed separately. No automated balance overwrite, project export, credential sharing or billable service is needed for this dry run.

## Offline and legacy behavior

Existing prototype data remains in place. Legacy scopes need a reviewed opening only once. Normal reading reductions and removals preserve already-awarded milestone high-water marks. Debug XP stays outside the protected wallet.

Solo care and reading can still update the local save while disconnected. A protected read previously enrolled online can submit a pending milestone after reconnect, subject to the elapsed server timer and high-water marks. A read started entirely offline reconnects at its reached position with no retroactive spendable XP. Offline Solo care remains local. Shared progress drafts are scoped to the account, adventure and book and can be retried. Shared offline care previews leave the ledger unchanged. Purchases require a current authenticated transaction.

The rules use emulator fixtures to verify the owner import preconditions, already-accrued first-reader XP, concurrent accepted care, lost-response replay, old-tab writes, stage projections, capacity and retirement. They do not establish the actual balances in anyone's account. A reviewed production opening has yet to be performed.

## Local reproduction

Build the complete emulator rules with `node tools/wardrobe/build-proof.cjs /path/to/exact-296-298-rules`. The builder checks the exact baseline checksum. Use the generated rules only with a loopback Firestore emulator on port 8796 and project `demo-wheel-child-wardrobe-accrual`. The lifecycle commands are `node tools/wardrobe/check-lifecycle.cjs /path/to/emulator.rules` and `node tools/wardrobe/check-accrual.cjs /path/to/emulator.rules`. The offline and loopback opening tests are `node tools/wardrobe/check-opening.cjs` and `node tools/wardrobe/check-opening-commit.cjs`.

Fantasy Emotes are included in the unpublished candidate. Solo uses locally rendered owned artwork. Each Buddy Read uses one latest-reaction document, with a server timestamp and a cooldown per accepted sender. The local evidence covers membership, ownership, freshness, no replay after returning to the scene, and no changes to XP or rewards. Aura Collection and Professor Atlas polish are queued separately.

See [Wheel Child balance review](OWNER-OPENING-HANDOFF.md) for the owner-facing read-only preview and separate import approvals.
