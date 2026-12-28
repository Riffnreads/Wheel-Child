# Wheel Child balance review

The owner approves two separate steps. First, approve a read-only preview of listed accounts and adventures. Later, after reviewing the preview, decide whether to approve creating those exact opening records. This handoff asks for neither approval now.

## 1. Approve a read-only preview

- Confirm the Firebase project and Firestore database shown in the Firebase Console. Use your existing Google account for that project. The current preview is v3. An earlier per-adventure opening file is obsolete. A Wheel Child player login is separate from the Firebase project login.
- Name each Solo account and Buddy Read to include. Review a private list of its exact account IDs and group IDs before any reads. Leave out any account or adventure you did not approve. Start with a small list. Tell us if anyone still has reading or care activity saved on an offline device.
- If you choose browser handoff, sign in yourself and open **Build → Firestore Database → Data**. The handoff is limited to the specific document paths below. It is useful for confirming the project, identifying approved saves and resolving discrepancies. Use the direct Firestore API for the actual opening preview because the import requires exact document version timestamps.
- For the API option, use Google Cloud CLI on your own computer with your existing project-read access. For a separate reviewer, project **Cloud Datastore Viewer** is sufficient to read. Sign in in Google's browser prompt yourself. The CLI can make authenticated Firestore reads and store the results locally. Keep credentials, OAuth tokens, login codes and raw saves out of chat and shared files. A project sign-in should stay under your control. There is no need for an account key, a database export or a billing upgrade.

### Which documents the preview reads

| Approved scope | Exact source documents |
|---|---|
| Solo account | `users/{uid}/adventures/main`. Its private snapshot contains the adventure registry. Count each approved distinct Solo adventure once, including only one copy of the active mirror. Sum its token balance into one account opening at `wcWardrobeWallets/s~{uid}`. Preserve its companion, care, book and retired-title checkpoints under that adventure’s namespace. |
| Buddy Read | `wcGroups/{groupId}` and `wcGroups/{groupId}/companionCare/_current`. Then get the named `wcGroups/{groupId}/companionCare/{creatureId}` and `wcGroups/{groupId}/readingRewards/{creatureId}` for each approved companion. If resolving missing opening information requires the old host's private save, request separate approval to get `users/{hostUid}/adventures/main`. |
| Opening status | Get only the deterministic target wallet IDs under `wcWardrobeWallets` and the associated owners' `wcWardrobeCapacity/{uid}` records. An existing protected wallet is excluded from a new opening. |

Use direct Firestore REST document GETs or `documents:batchGet` with an explicit list of document names. Retain each exact `updateTime` or confirmed missing document. Keep the raw values in a private local file. The offline planner, `node tools/wardrobe/plan-opening.cjs /path/to/private-review.json`, prepares proposed balances, source checkpoints, existing reading milestones, version checks and create operations. The owner sees just the approved names, token openings and any unresolved values. No project-wide query, chat export, credential transfer or write is required. Confirm the read estimate fits the project's remaining no-cost Firestore quota before proceeding.

## 2. Review the preview before approving any import

- Compare the preview's amounts with the last synced adventure balances. Refresh any affected entries if someone made progress or if their old tab was still open. Keep spending disabled while reviewing.
- Ask to correct any mismatched balance, companion identity or previously paid milestone before approving. Leave out unresolved scopes. Approve the exact list and opening amounts only after they agree. These are carried-over balances from existing saves.
- After a separate approved destination preflight, a later import uses the same user-controlled project sign-in with permission to create the approved protected records. The approved scope is limited to newly created account or Buddy wallet, Solo adventure, source, reviewed book and capacity records. One Firestore commit checks the reviewed source versions and requires each destination to be absent. If a source changed or any destination already exists, the commit fails for that scope. Get a fresh preview and secure a new approval for that scope.
- If an existing capacity record requires an update, separate it from the create-only import and review its exact version and change before authorizing anything. Existing saves, care and reading records are read-only throughout. The import is not a rules upload and does not enable purchases. Compare the actual new wallet openings with the approved preview before separately deciding when to enable spending.

The local emulator has rehearsed stale-version rejection and an opening imported exactly once. No production Firebase reads or writes were performed for this handoff.

## Prepare one create-only request offline

Use the private V3 preview already produced by the pinned offline helper. After separately approved destination preflight, select one reviewed `s~<account-id>` or `g~<group-id>` scope. Run the following locally with a new private output path.

```sh
node tools/wardrobe/prepare-opening-request.cjs PRIVATE_V3_PLAN ONE_REVIEWED_SCOPE NEW_PRIVATE_REQUEST
```

This writes a new mode-0600 REST request without contacting Firebase. The summary prints the opening amount, the number of source checks and proposed creates, and both checksums. The output carries exact source `updateTime` or expected-absence checks and an `exists:false` precondition on every destination. It cannot update cutover settings or another scope. Review the output on the owner’s device. A separately authorized operator may later submit it to the approved project’s Firestore `documents:commit` endpoint with their own project identity. Do not submit prepared requests before exact approval. A failed precondition requires a new scoped preview, with no retry against stale versions.

Each imported wallet starts **closed**. Keep `wcWardrobeSettings/cutover.purchases` false during import and reconciliation. Compare actual opening amounts and checkpoints with the approved preview and resolve any stale owner tab or unsynced activity first. Enrollment and application cutover have separate gates. Opening reviewed wallets and changing the global purchases flag to true require explicit separate approval. The global flag controls all purchases, including the Shared Chapter pack, independently of daily rewards.
