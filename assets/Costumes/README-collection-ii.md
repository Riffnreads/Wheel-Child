# Wheel Child — Costume Collection II (assets-only)

Eight unique unlockable outfit sets, 30 evolution forms, five PNG poses per form. Each set costs 300 tokens once, persists and auto-adapts as the species evolves. No additional cost per evolution. Default look remains available free; original creature art stays untouched. Collection II is supplemental to Collection I; merge both catalogs, never overwrite the existing Collection I manifest or costumes.

| Species | Costume | Evolution forms |
|---|---|---:|
| Cat | Starlit Sorcerer | 3 |
| Otter | Wayfarer's Journal | 3 |
| Wolf | Hearthbound Scout | 3 |
| Griffin | Aether Navigator | 3 |
| Dragon | Runesmith | 4 |
| Phoenix | Twilight Muse | 4 |
| Leviathan | Reef Bloom | 5 |
| Behemoth | Wildwood Keeper | 5 |

## Integration
- Use the included manifest to resolve the appropriate complete PNG by species, owned/equipped set ID, evolution stage, and interaction state. Manifest stage numbers are human-facing 1–5: convert the existing renderer's zero-based stage index exactly once. Idle and all four interaction frames are transparent 512x512 files, aligned to a consistent baseline within each form; use existing animation state transitions and check in-app position/scale before acceptance.
- Keep original default poses and original companion state, XP, happiness, reading, evolution, membership, rules and data intact. Do not overwrite index.html (live prototype). Test index(1).html and current renderer only; integrate after current Buddy Read repair. No paid services or extra APIs.
- One shared Buddy Read purchase should permanently unlock the costume for the members at the time of purchase in their account collection, usable in future adventures. The equipped appearance for a shared companion still belongs to that Buddy Read so all current members see the same look. Solo purchases are personal. Define and verify how future joiners behave before implementation; do not accidentally grant duplicate entitlements or spend shared tokens twice. Honor existing host/admin controls.
- Replace placeholder shop categories with Costumes, Backdrops, Emotes, Banners, Icons, and Effects as appropriate. Use actual current companion art in Customize instead of the placeholder cat. Rename Edit to Customize for wardrobe/backdrop selection; keep the name pencil separate. Add a compact optional emote button in upper-right corner of companion scene.
- Agreed initial prices: costume sets 300, backdrops 200, profile icons 75, emotes 100–150. Banner/effect prices still to be decided. Backdrops should have noticeable but tasteful ambient motion using lightweight CSS/Canvas layers, with reduced-motion support.
- This ZIP is artwork and metadata only. No shared-system code or Firestore changes are included. Test purchases, account ownership persistence, shared behavior, spontaneous evolution, idle/blink/interaction state selection, correct fallback to default, and mobile and desktop sizing before deploying.
