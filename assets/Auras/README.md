# Wheel Child — Fantasy Aura Collection

Eight transparent, universal magic aura overlays, each costs **150 tokens**.
No Aura is always free. No companion, stage, costume or backdrop restriction.
These assets are independent of the companion sprites and do not modify any
existing app code. Use the named manifest IDs, never file names as ownership keys.

## Visual composition

The 512×512 RGBA PNGs have an empty center and a low elliptical magic ring.
The texture's ground anchor is (0.5, 0.8046875), i.e. (256, 412) in its canvas.
Place the anchor at the companion's *existing visible ground/feet anchor*, not the
center of the image or the scene bottom. Use the existing companion layout and
responsive scale. An initial overlay width of ~1.4× the visible companion width
(minimum reasonable size, maximum safe scene width) works for small compact pets;
for long/wide or flying forms size to scene proportions and use the underlying
stage-specific ground plane. Do not move, resize or crop the companion itself
to fit an aura. Verify visually in portrait and landscape. Keep the ring just
inside the viewport even on smaller screens. Use a behind-sprite layer above the
backdrop, with optional decorative particles around the silhouette. Pointer events
none for all effects; don't interfere with care buttons, emotes, or chat.

## Motion

The manifest supplies an animation preset, loop duration, colors, opacity
range and pulse scale. Ease the ring from 0.985 to 1.025 and back around the
ground anchor with a soft opacity cycle; no jumps or harsh flashes. Add a small
set of up to eight reusable DOM/CSS particles per visible aura (or render with
existing CSS/canvas effect engine); use transform/opacity animations only, not
new PNG frames or video. For each preset:

- arcane: violet sparks slowly rise with a slight lateral curl, fading out.
- snow: small crystalline snowflakes descend slowly at the outside edges.
- embers: warm orange sparks rise more visibly; stagger duration and flicker.
- bubbles: aqua bubbles float upward and expand slightly as they fade.
- fireflies: chartreuse dots meander and pulse gently at different rates.
- petals: pink droplets/petals rotate and drift diagonally downward.
- stars: golden points twinkle and trace slow, short orbit arcs.
- shadow: violet motes drift upward with low-contrast smoke-like opacity pulses.

Keep the real transparent asset visible even with reduced motion; disable moving
particles and loops under prefers-reduced-motion. Pause animations on hidden tabs,
when leaving the scene, or when the effect is offscreen. Never generate new image
frames at runtime or use paid APIs. No effect should obscure a companion face or
interaction labels. The art is already generated; no new external service needed.

## Shop and equipment

- Add an Auras tab alongside Costumes, Backdrops, Icons and Emotes.
- 150 tokens for each global aura. Display its PNG on a contrasting preview
  tile, selected price, Owned and Equipped states, and a preview if needed.
- One equipped aura per active adventure. No Aura is a selectable free reset.
  Equip/unequip is free for owned assets; buying is idempotent and must not
  double charge. Do not treat unequip as removal of ownership.
- Store equipped aura ID separately from costume, backdrop, and evolution
  stage. Persist chosen aura as the pet evolves, and across reloads.
- Solo purchases use personal tokens/ownership. For buddy adventures, use
  the already-approved shared cosmetic purchase and membership entitlements:
  all members at purchase receive permanent individual unlocks that can be
  used in later adventures. Group selection follows host/admin permissions.
  Group ownership must not silently override a member's unrelated personal/
  solo equipment. Do not allow nonmembers or unauthorized users to change
  group equipment; do not grant a purchase to future joiners retroactively
  unless the existing approved general shared cosmetic rules explicitly do so.
- Reuse existing shop transactions, entitlement storage and shared adventure
  sync. Auras do not alter XP, happiness, tokens, care cooldowns, reading
  progress, stage thresholds, or emote events. No new polling. Keep Firebase
  on free tier; preserve existing Firebase data/rules and functionality.
- Unknown, absent, invalid or unowned aura IDs fall back to No Aura safely.
- Maintain existing working Reading Lounge, Buddy Wheel, Bookshelf and
  host/member UI. Do not roll back any changes or modify index.html.

## Integration QA

Check all eight images are served, no unexpected seams, center transparency.
Use multiple creatures/stages: egg, small cat/otter, winged griffin/phoenix,
late large dragon and leviathan/behemoth. Verify at 320px, 390px, 414px and
desktop, with costume and backdrop independently equipped. Test purchase,
repeated purchase protection, equip/unequip and reload, change stage,
switch adventures, host/member sync and durable unlock, emote simultaneously,
reduce-motion, leaving/reopening the screen. Confirm no network writes from
visual animation, no new backend costs, no changes to live prototype.

The preview sheet is a static composition of existing companion and backdrop
assets with these actual aura textures, not a rendered animation or live app.
