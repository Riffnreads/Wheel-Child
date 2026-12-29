# Optional private covers on 321

Staged for review only. Keep both provider gates off until owner approval and a permitted browser check. Browser and emulator QA used local accounts and intercepted public catalog and missing-image responses. No actual provider access, redirected request, live image load or production update was tested.

## Integration

The picker searches only after explicit submission. A valid ISBN can fall back to separate title and author fields, then one combined query on empty results. The page shares a 1.1 second minimum interval and 32-entry, 15-minute cache. Closing the profile or changing accounts clears the cache. Unavailable results keep the manual book and local placeholder. Exact normalized title and any existing author must match. Choosing another matching row replaces only the cover reference.

The optional owner-only document lives under wcReaderBookCatalog/{uid}/books/{bookIdentity}. It stores title, author and a strictly shaped reference only. It never supplies reading identity, progress, page counts, rewards, history evidence or visitor fields. No image bytes or arbitrary URLs are saved. No bulk search or backfill. A visitor sees only the existing authorized shelves and their local placeholders.

## Rules and operating limits

Build from deployed d07b9c45 using tools/profile/build-catalog-rules.cjs. The older 70abf019 artifact is invalid because replacement-string expansion interpolated trailing rules into regex anchors. The corrected generator inserts a literal fragment via callback. Review cumulative 16d5120d separately from Reading Circle.

The signed-in config document wcBookCatalogConfig/availability is read-only to clients. Absent, denied or disabled means no provider lookup. Search and save each force a fresh gate read. Only enabled plus covers permits loading selected image references. Visible rows share a config lookup for up to 60 seconds and deduplicate private reads by identity per open profile. Save writes one owner metadata document with a rules-side config check. Cover requests use the small direct URL with default=false and no referrer. An already mounted image or cached config may outlive a gate change. Close and reopen Profile for a fresh check.

Testing uses node --test tools/check-open-library-catalog.test.mjs and the separate Catalog321QA archive. The deployed app and rules remain unchanged. Reverting to 321 leaves any future private metadata dormant. Do not mix the standalone rules with another staged branch without a cumulative review.
