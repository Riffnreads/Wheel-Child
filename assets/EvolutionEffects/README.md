# Wheel Child evolution cinematics — fantasy

24 transparent 512×512 PNGs: distinct gather, release, and signature final
evolution effects for each of the eight fantasy companion species. These are
not purchasable/equippable auras and do not change companion identity. They
are visual effects, intended for lightweight animation over the existing
creature artwork. The attached motion proof is an offline composition, not
an implemented or deployed change. No new music, video assets, services,
or paid APIs are required.

## Use the approved actual companion art

Use the current app's canonical species/stage resolution for the OLD and NEW
idle artwork, and its normal stage/cosmetic/background placement. Capture
the old visual before advancing. The new form must use the actual attained
stage and any owned/equipped costume that persists across evolution; preserve
the chosen backdrop and aura. Do not bake portraits into the effects.
Keep the creature's ground anchor stable and use existing responsive bounds,
including for flying, aquatic, wide, and egg/hatchling art; make the effect
fit the scene, not the creature fit the effect. Do not hide the scene's
controls longer than playback. Don't introduce random angry portrait cutaways
or flat Game Boy-style screen wipes.

## Timeline / animation implementation

The durations, intensity, individual stage labels, and 22 transition variants
are defined in manifest.json. User-facing stage numbers are ONE-BASED;
adapt the existing zero-based state indices where appropriate. Manifest
values are visual-only, not unlock thresholds or XP/token/happiness rules.

Use one finite presentation engine with distinct species-specific motions.

- 0–8%: show the old form. Dim the actual scene gradually; allow an
  anticipatory pause.
- 8–34%: gather texture appears from the ground or surrounding space,
  scales smoothly and rotates/wobbles gently. Use independent elemental
  trails/particles moving along curved paths; not just a static opacity wipe.
  Different elemental motifs have specific behavior below.
- 34–46%: old form glows/silhouettes while the gather texture grows and
  briefly hides it. Escalate the buildup, then briefly suspend the motion.
- 46–58%: smooth local reveal; old form disappears under the magical
  occlusion, new form appears at its existing stage anchor. Release expands
  outward and fades, with separately animated sparks, petals, feathers,
  water droplets, ice or stone particles. Use the release texture's open
  center to reveal the new sprite. A brief localized glow is enough; no
  full-screen blinding flash or repeated strobing.
- 58–76%: new form settles into place with its existing scaling and no
  forced oversizing; remaining particles disperse, scene lighting returns.
- 64–100%: on final tiers, show the actual new stage name and a short
  awakening label; hold the new form long enough to appreciate it, then
  return to normal controls. Use live text, not text burned into images.

All final evolutions have an EXTRA signature texture (the finale artwork).
Fade it in during buildup at ~16–38%, then expand/part/rotate by species as
the new form emerges. Use as a layer BEHIND the new sprite, with release
effect in front, leaving the face and body visible. For Otter/Baby’s easy
difficulty final, the two water gates part to frame the final River Guardian;
it's still satisfying but not comparable to mythic power. Use actual
left/right masks or clipping to animate the water/stone halves independently.
Battle-Hardened finals feel bigger, with inferno gates/fiery wings and a
longer hero hold. Mythic finals at 15 reads are dramatically more intense:
environment dimming, sweeping scene-scale vortex/levitating stone arch,
brief camera push-in and restrained rumble (only if motion allowed),
multiple expanding ripple/shock rings, slower suspense, larger release
and longer final hero hold. Never move the true underlying companion
placement or change the app camera persistently.

### Species motion identity

- Otter: currents rise from its feet, spiral and part into detailed twin
  water gates; water droplets rise and fall, widening floor ripples.
- Cat: moonthread curls around the cat and unwinds like enchanted yarn;
  small violet sparks, crescent crown and ethereal wisps for final.
- Wolf: cool lunar mist circles the wolf, frost shards rise and scatter;
  the final crescent crowns the scene, crystalline ice radiates.
- Griffin: rising feathers and wind give way to branching blue lightning;
  final thunderwing arcs frame its wings, with gold feather trails.
- Dragon: heat gathers and embers wrap around it; first hatchling transition
  may suggest the existing shell splitting through light/crack paths,
  then drake/wyvern rising flame; final Crimson Inferno gates with obsidian.
- Phoenix: falling sparks/ash, then feather-shaped flames lift and unfurl;
  bright feather release, final enormous fiery wings of rebirth.
- Leviathan: deep-ocean pressure, currents spiral around its silhouette;
  expand with bubbles and blue water fragments. Final Primordial Maelstrom
  opens from a huge ocean vortex; use slower spiral/pressure anticipation,
  expanding waves and a mythic hero reveal.
- Behemoth: earth/stone dust gathers and rock shards slowly levitate;
  gold fissures spread across ground. Final Worldquake: levitating stone
  arch, animated fissures, scene-scale release and hero hold. Keep actual
  world titan visible through the debris; no realistic destructive assets
  or damage to game state.

## Playback boundaries and reliability

Animation is purely presentation, not the mechanism deciding whether
evolution is earned. Use already-approved evolution eligibility, progress,
existing transaction and state persistence. Do not write to Firebase per frame,
do not duplicate rewards or evolve twice, do not change existing read count
thresholds or reset a saved stage. If the accepted transaction fails, restore
the correct current state and don't falsely present the new form. On success,
persistence/reload/reconnect must resolve to the authoritative new stage even
if the animation is interrupted, skipped, fails to load, reduced motion is
enabled, or the app is closed. Use a local guard/token to prevent duplicate
playback and keep the existing host/admin authorization, shared member sync,
and other readers' data. If the existing shared evolution event is fresh and
the member is actively viewing the same companion scene, they may see the
same local presentation; no new polling/always-on listeners, no replay on
initial load of an already-evolved state. Do not replay animations when
switching screens or reopening the game. Keep costume, backdrop, banner,
emote and care states independent. Pause idle blinking/care effects during
the one-time active transformation, then resume normally.

Preload only active species' required two/three small textures and old/new
sprite, use transform/opacity and bounded reusable particle count (e.g. 12–24
normal, 24–40 mythic). Pause animations in hidden tabs; skip/finish visual
playback safely and restore controls. Prefer CSS/Canvas/WAAPI with requestAnimationFrame
rather than rendering/compressing videos or downloading heavy libraries.
Respect prefers-reduced-motion: immediate or gentle short crossfade with
text, no rumble, no intense zoom or flashes. If texture fails, use the short
crossfade fallback, not a broken state.

## QA / integration

Integrate from the current test build, keep index.html untouched. Ensure the
new art and CSS presentation are separate from progression/transactions.
Validate all 22 transitions, every existing eligibility rule, evolved save
preview and persistence; at least one initial, intermediate, and final
case per difficulty. Use actual canonical assets and compare 320/390/414px
desktop and mobile. Verify final title, silhouette swap, no clipping, no
duplication of XP/token/happiness/stage, no regression of companion care
buttons, save/reopen, shared host/joined reader sync, and reduced-motion,
interruption, asset-failure and replay guards. Preserve current Firebase
rules/data, Reading Lounge, Wheel, Bookshelf, and Pro's current fixes.
No extra hosting costs, paid APIs, or new services.

Reference proofs show conceptual visual choreography, not production runtime
behavior. Integrate and test in the real app before deployment.
