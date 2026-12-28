# Wheel Child — Fantasy Adventure Banners

Eight universal decorative headers for both Solo and Buddy Read.
Each costs 150 tokens. Default Header is free. All images are 880×220 WebP
with no baked title or text. They are customs for the adventure, not the
companion, so they remain across costume, aura, backdrop and evolution changes.

## Layout and responsive rendering

Use the existing adventure-name/title strip in each hub. In the earlier
shared hub markup this is .buddy-group-heading and #activeBuddyGroupName.
Inspect current markup before integration and use the corresponding current
element. Apply the equipped banner as the decorative background of this
existing heading, not behind the entire hub or an additional row. Preserve
all existing heading content, name/edit controls, tabs, progress bars,
companion art, and header navigation. Keep text live and accessible; the
title shown in preview art is just an example and must not be used as
a baked image. On equipped banners use the manifest's light text color
with a subtle dark text shadow and/or center gradient, retaining the
existing full title in accessible text/title. The central 45% is especially
dark and empty, and creative edge details should stay visible.

Use container proportions close to 4:1 at mobile widths, e.g. 320px wide
renders at 80px high; limit desktop height and visual width to the existing
title container rather than growing the header solely because screen width
increases. An inner max-width around 600px and a fluid 4:1 background work
if compatible with current layout. Avoid large stretches or hiding artwork.
Use background-size:100% 100% only close to original aspect ratio.
When space is very constrained favor safe consistent title fit over exact
ratio. Keep the original edit control reachable by keyboard/touch. Allow
long names to fit within their title region by sizing or at most two lines
with an accessible full label, or existing ellipsis behavior if necessary.
Do not block controls with decorative layers. Use a CSS-only decorative
background, no network polling or extra data writes. No external APIs.

## Shop, equipment, and ownership

- Add a Banners category to the existing shop and adventure customization
  editor for Solo and Buddy Read. All eight are 150 tokens; Default Header
  is free, selectable at any time, never consumes an unlock.
- One banner equipped per adventure; owning a banner doesn't change the
  adventure name, companion, costume, aura, icons or backdrop.
- Solo banner purchases use the personal wallet and permanent ownership;
  equipment is per solo adventure. Buddy purchases use the existing shared
  group cosmetic rules; permanently grant the purchased banner to each
  existing eligible member so it can be used in future adventures.
- In a shared adventure, all current members see the same equipped banner.
  The host/admin equipment permission follows existing group cosmetics.
  Preserve personal/solo equipment and other groups' equipped choices.
- Reuse current catalog, token transaction, ownership and membership sync.
  No duplicate purchase charge; no duplicate unlock. Equip and unequip
  free for owned assets. No reset or deletion of entitlements. Invalid,
  missing, unavailable or unauthorized banner falls back to Default Header.
- Save only stable manifest IDs in existing app persistence. Keep all other
  existing data, Firebase rules, shared mechanics and free tier intact.
  Art-only branch; do not change index.html or roll back existing features.

## Acceptance checks

All 8 thumbnails render; title stays legible, name editing works, no overlap.
Test solo purchase/equip/unequip/reload and switching adventures; buddy
host/member live equipment, purchase entitlements, unauthorized user and
duplicate purchase prevention; verify group and solo customization independence.
Use short and long title names at 320px, 390px, 414px and desktop. Ensure
header is compact and companion/tabs remain functional and visible. Verify
previous Reading Lounge, Buddy Wheel, Bookshelf, care buttons and user data
still work. No new subscriptions, paid APIs, or Firebase billing.
