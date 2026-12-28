# Distinct Mythic final-evolution overrides

This companion add-on supersedes ONLY the final Leviathan (stage 4 -> 5)
and Behemoth (stage 4 -> 5) generic gather/release choreography in the
previous EvolutionEffects manifest. The owner approved the revised River
Guardian sequence; leave it unchanged. Keep all other 20 transitions,
eight species themes, and original cinematic assets. Both Mythic finals
remain 10.5 seconds, but use entirely different visual choreography rather
than the same generic glowing cocoon or radial ring swap. These are
presentation-only changes. The actual evolution threshold, state, eligibility,
reward math and database behavior are exclusively the existing app's logic.

## Primordial Leviathan: Abyssal Descent → Ascension

- At 0–1.5 seconds: show the existing Abyssal form and its actual stage
  surroundings; dim and cool the existing environment gradually, gently push
  camera in (no full-screen flashes).
- 1–3.5: animate abyssal-rift.png as a LOW HORIZONTAL dark ocean-floor
  opening expanding beneath the old companion. It is not a vertical portal.
  Move the old form DOWN toward/below its ground anchor and shrink it slightly
  as if drawn down, clipping at the rim and using a foreground water edge
  so the old form vanishes into the actual rift. Cyan water trails/bubbles
  move downward and inward toward the opening.
- 3.5–4.5: suspense beat; darkened environment and open rift, a few moving
  bubbles/particles, no creature visible. Do not use the generic gather
  cocoon overlay here.
- 4–6.7: upwelling-current.png rises VERTICALLY out of the opening.
  Use this tall translucent current as the background/foreground reveal
  layer; duplicate mirrored/offset streams if desired. The new Primordial
  character begins BELOW its anchor, then rises through the rift and unfolds
  into its existing final position. Clip below the rift during the emergence.
  Swap the visual under water, not a direct sprite fade in the middle.
- 6.15–8.0: ripples and bubbles travel UPWARD and outward, rift closes,
  return the scene lighting and let final form settle in its actual layout.
- 7.45–10.5: title with actual stage name, subtitle concept "Mythic Evolution •
  Awakened from the Abyss", hero hold, then restore controls. Keep pet pose,
  owned costume and equipped backdrop intact as appropriate.

## World Titan Behemoth: Seismic Fracture → Eruption

- 0–1.5: Worldbreaker on its actual background, low rumble and warming ground
  glow (moderate camera shake only if motion enabled).
- 1–3.4: open branching glowing fractures along the existing ground plane
  using worldquake-floor.png at the feet; gently reveal/scale its low,
  horizontal fractured platform. Draw extra jagged golden crack paths from
  the feet outward in CSS/canvas. Existing Worldbreaker starts to sink
  toward the fissure while individually animated stones rise.
- 2–4.6: levitate 6–10 instances of rising-boulder.png, varied scale, slight
  rotation/mirror, different speeds; two foreground slabs part, obscuring
  the old body. Keep the atmosphere dusty but not an opaque screen wipe.
  Use dust and actual moving stones instead of a circular energy cocoon.
- 4.65–6.2: World Titan erupts/rises from below through the fractured earth,
  rocks are thrown outward and fall (ease with gravity), briefly overshoot
  upward and land. Use actual canonical World Titan sprite/stage placement.
  Do not stretch anatomy or resize actual gameplay model.
- 6.15–8.0: localized ground impact, expanding golden shockwave rings,
  outward stone/ember particles, fractures fade and camera stabilizes.
- 7.35–10.5: title "World Titan", subtitle concept "Mythic Evolution • The
  Earth Awakens"; hold the new form unobstructed, restore interaction.

## Integration boundaries

Use mythic-finale-overrides.json by matching existing visual transition ID in
the primary manifest, not as a separate evolution route or unlock rule.
The four new PNGs are separate assets with transparent gutters. The proof
clip was generated using actual app companion/background assets, while
runtime should use the currently equipped art/state and existing anchor
for desktop/mobile. Clip VFX to current scene and keep the UI responsive.
No new video playback dependencies, paid services or audio; effect visuals
can render with CSS transforms, Canvas/WAAPI and bounded particles.
No direct database writes from visual playback, no duplicate rewards,
no new polling, no changed existing thresholds. Honor existing successful
evolution commit, host/admin permissions and fresh visible member sync,
interruption/skip/reset, asset-failure and reduced-motion behavior in
the primary README. For reduced motion skip descent/rumble and rapidly show
the authoritative new stage with simple text/crossfade. Do not interfere with
existing working features, saved adventure previews or Pro's latest work.
Verify both actual final forms on desktop/mobile and host/member before deploy.
