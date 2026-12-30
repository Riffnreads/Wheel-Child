# Wheel Child — Fantasy storybook realism asset staging

**This is an asset handoff, not a deployment.** The original Fantasy identifiers, creature stages, unlock milestones, equipped costume ownership, profile icons, rewards, effects, and stored app data must remain unchanged. Do not add this to Pro's queue until Chris authorizes handoff; leave main and index.html untouched. Integrate in the test build on an isolated branch only, upon authorization.

## Approved art direction and scope
Storybook realism, warm natural lighting, muted jewel-tone palettes, textured fur/scales/fabric and grounded environments. Keep recognizable silhouettes and stage progression. Distinct interaction personality, especially increasing dragon fire during play. Atlas tutorial and Library Dash use the same updated character identity; keep existing runner environments/obstacles which fit without regeneration. Do not reinterpret existing game currencies, ownership or difficulty.

## Assets
- Base pack: 30 new transparent idle candidates, 10 default habitat WebPs, 8 discovery icons. All master sprites use a 768 × 768 logical canvas and common baseline anchor [384,728].
- Base interaction pack: 120 generated frames (blink/pet/play/feed across all 30 forms), validated alpha and alignment against idle. Use per-file anchors and canvas metadata. Dragon play extended canvas is intentional; allow fire to extend outside the nominal body box without scaling body down or clipping the effect.
- Wardrobe: two existing costume IDs per species, across all 30 forms (60 idles). Each corresponding form has four interaction images. Preserve price, existing purchase IDs and permanent account/group entitlements. Costume replaces clothing, not the creature identity or progression; outfit persists through every stage. Both sets have separate stage-specific art, not separate purchases.
- Atlas: selected storybook realism treatment, new active tutorial frame cells (same sheet geometry) and rear run/jump plus front turn/jump frame variants. One unavailable diagonal glance uses safe left-facing fallback rather than incorrect direction.
- Reward backdrops: 11 targeted refreshed WebPs, five existing backgrounds retained. The reward manifest contains actual placement baseline and crop positions; use them, not a solitary generic baseline.

## Integration risks — do not simply swap all old files
The legacy scripts/stage-one.js currently match image.src against canonical original idle source and use advanced decodeFrame placement onto original idle canvases. These dimensions/placement constants are designed around the old sprite assets; applying them to the new 768-square assets would crop and shift characters. Maintain authoritative gameplay IDs and active scene recognition separately from art paths. Render new assets with a common logical master size and each frame's anchor; do not apply legacy canvas decode transforms to these new assets. Do not fall back to an incorrect stage or locked preview.

Use a separate new assets/RealisticFantasy tree or equivalent reversible overlay. companion-art-map.json maps 30 old idle sources and 120 old action paths to suggested separate new paths; verify against the latest checked-out version before wiring. Keep original art reachable for rollback and review. No runtime code has been changed by this package. Avoid reusing an image element's old CSS sizing/translate by filename; no automatic "fit entire image" for extended dragon fire frames. Maintain floor and perch contact; relative size and stage growth are scene presentation concerns, not changes to gameplay.

## Acceptance
- Check every species and stage in desktop and 320, 375, 414px widths, including solo and buddy views, current and favorite companion, collection and shop preview. Compare front/backdrop fit, stage scale, idle-to-action anchors, no edge clipping, true alpha (no white/black boxes), contact shadow layering and reduced motion.
- Verify Amethyst Vault dragon egg and Dusklight Garden phoenix egg seat on their platforms using canonical .66 and .72 baseline; stage-3 wolf, Behemoth calf in Celestial Mesa, and dragon scenery are deliberately muted. Preserve chosen reward backdrop during evolution; user can choose original backdrop again.
- Exercise costume equip, evolution, changing costume, and all four care interactions. Never modify XP, cooldowns, achievements, completed reads, Firebase, currency grants, permission or account schema. No paid services.
- Atlas remains identifiable before race, front hop/turn then rear run, jump and finish turn/cheer. No new physics behavior required; maintain arrow/Space, mobile swipes, buttons, validated reachable obstacle sequences and rewards protection.
- Existing evolution effects are independent of the new creature art. Keep approved species-specific cinematic mechanics and mythic overlays. Use updated art in the final reveal and test for old art flashes, misaligned silhouette, layer clipping, and backdrop persistence. Do not replace an approved effect just to restyle it.
- Unlock and discovery previews remain spoiler-safe. Show actual unlocked evolution or silhouette for undiscovered form. Developer unlock must not grant real ownership/achievement/discovery rewards.
- Confirm back/forward behavior and no regressions in shared reading, group permissions, profile icon equip, and shop. No automatic push or deploy.

## Collectible emblems
32 original catalog entries, IDs and cost preserved. Candidate SVG-free raster badges use antique brass, enamel, muted jewel hues and the existing symbolic motifs. Manifest retains each original legacyPath and entitlement metadata; the artwork change should be independent from ownership, profile selector, achievements, and Buddy Read group authorization. Default/discovery icons are separate from paid emblems; prototype calf must not be made available unless actually discovered through the real unlock flow.
