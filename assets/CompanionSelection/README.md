# Companion selection refresh — design handoff only

The companion-selection art currently includes baked lettering, ornate gold borders, and busy purple glow. Rebuild the interface around canonical idle sprites and the same existing environment images, using readable HTML for all labels, controls, progress and descriptions. This is a design specification, not a live implementation or deployment.

## Direction
- Ground the panel in the quieter espresso-plum and antique gold visual system of the refreshed library / Solo Study / Buddy Lounge. Tokens in `manifest.json` are reference values. Prefer shared theme tokens from the current app where available; avoid another global stylesheet override.
- Outer panel #251f25; card #30272f; evolution tile #1e1a20; fine quiet #4b4046 borders; selected state #65506b with #d5b888 outline/check; cream #f3ebdc and muted #b5a9ae text. No gold glow, bevels, giant purple panels, gold-filled unselected controls, faux-lettering or decorative baked titles.
- Desktop selection: two companion cards in each difficulty section. Keep section heading and existing milestone summary outside artwork, then two equally sized cards. Cards include a contained, separately layered transparent stage-1 idle sprite over the canonical environment with a slight neutral dim overlay, followed by the live species and starting-form names. Align feet/baselines within cards; do not crop bodies, wings, tails or eggs.
- Expand the selected companion immediately after that card's row, **not** beneath the whole catalogue. Evolution path: one tile per form, stage art + live form name + existing milestone label, starting form highlighted. Create/continue remains inside the expanded panel.
- Mobile: two cards where space permits; maintain readable labels and large touch targets. Wrap evolution tiles into rows (e.g., 3+2 on a large mobile for Mythic; 2+2+1 at 320px). No mandatory horizontal scrolling or tiny text. Keep the expansion directly below the selected section and create button visible without unnecessary scrolling. Retain existing header, back/Cancel, name/group fields and exact validation.
- Saved Adventures: replace old baked species portrait in saved-card/list and saved preview only with the **actual unlocked form** over an appropriate environment. Preserve current name/group, actions, counts, progress and selection behavior. Do not replace profile avatars, shop-earned icons, sigils, crests, banners or emotes. Keep owned/equipped costume, selected backdrop and aura logic when supported by the current renderer. Do not reset it on evolution or alter established hub sprite positioning. Scope styling to creation and saved adventure surfaces.

## Catalog and implementation
`manifest.json` is a verified read-only reference extracted from `index(1).html` at the source commit. It includes all 8 species / 30 forms / 40 unique model and environment paths. Paths are case-sensitive; historical spellings (Pheonix, Riverguard) are intentional. The base background array in the existing saved-card helper uses last-known fallback for forms without dedicated backgrounds; this reference mirrors that behavior. Always prefer the current live authoritative art resolver (including purchased / equipped variants and newer stage backgrounds) when integrating. It is not a new data table to maintain in parallel with the runtime.

- The existing creation surface includes `#speciesGrid`, `#speciesPreviewBlock`, `#speciesPreview`, `#speciesPreviewArt`, `#speciesPreviewName`, `#createCompanion`, `#createError`, `#cancelCreate`. Its `showSpeciesPreview(anchor)` already controls inline placement; replace the baked card image within that existing flow rather than duplicate selection or event handlers.
- Existing group labels from source: Casual (Cat/Otter, 2 / 4 points); Standard (Wolf/Griffin, 3 / 6 points); Battle-Hardened (Dragon/Phoenix, 3 / 5 / 8 completed reads); Mythic (Leviathan/Behemoth, 2 / 5 / 10 / 15 completed reads). Preserve stage-zero internal values and show Stage 1 to users for the first entry.
- Important source discrepancy to flag rather than silently change: the current UI describes Behemoth as completed reads, while the current `evolutionUsesReads` helper explicitly includes only Dragon, Phoenix and Leviathan, so Behemoth currently falls back to `state.books` points. The old baked image alt labels also mislabel some Casual/Standard point milestones as reads. Let the live eligibility mechanism be authoritative; do not fix gameplay in this visual pass. Keep the existing documented presentation until the owner separately resolves the Behemoth mismatch.
- Preserve `DIFFICULTIES`, `currentDifficulty()`, `evolutionProgress`, `evolutionCounter`, happiness gating and Otter manual evolution, unlock conditions (including current Behemoth test state), `wcSavedStage` / `wcStageName` and shared-buddy projection, local/remote data. Do not implement new thresholds, mutate Firebase, read counts, levels, XP, or rewrite the authoritative selection/create/continue handlers.
- Never load old `Creature_previews/*` or `Creatureportraits/*` title art for the redesigned cards. Leave those assets untouched so other features can still use them. Use `object-fit:contain` for the sprite, crop only the scenery (cover), reserve dimensions to prevent layout shift, lazy-load non-visible stage tiles and keep transparent sprite edge padding as authored. Fallback to sprite-only neutral gradient if a background fails; use available actual form resolver or plain text if an idle asset cannot load. Never use the wrong companion or stage.

## Example CSS direction (reference only)
```css
.wc-choose .companion-row {
  display:grid; grid-template-columns:repeat(2,minmax(0,1fr)); gap:12px;
}
.wc-choose .companion-card {
  background:var(--wc-card,#30272f); border:1px solid #4b4046;
  border-radius:14px; padding:8px; text-align:start; min-height:44px;
}
.wc-choose .companion-card[aria-pressed="true"] {
  border-color:#d5b888; outline:1px solid #d5b888;
}
.wc-choose .companion-scene {
  position:relative; isolation:isolate; overflow:hidden;
  aspect-ratio:16/9; border-radius:9px; background:#241e25;
}
.wc-choose .companion-scene-bg,
.wc-choose .companion-scene-model { position:absolute; width:100%; height:100%; inset:0; }
.wc-choose .companion-scene-bg { object-fit:cover; filter:brightness(.65); }
.wc-choose .companion-scene-model {
  object-fit:contain; box-sizing:border-box; padding:5% 7% 4%;
}
.wc-choose .evolution-path {
  display:grid; grid-template-columns:repeat(auto-fit,minmax(min(100%,120px),1fr)); gap:9px;
}
.wc-choose button:focus-visible { outline:2px solid #d5b888; outline-offset:3px; }
@media(max-width:380px) {
  .wc-choose .evolution-path { grid-template-columns:repeat(2,minmax(0,1fr)); }
}
```
Adapt selectors and tokens to the existing app. The selected detail should span both cards via grid-column:1/-1 or sit in an independent inline section. Avoid brittle hard-coded dimensions.

## Accessibility & QA
- Entire companion card is an existing real button / radio-equivalent, preserving keyboard activation and logical tab order, with visible selected styling plus non-color check and accessible name. Use `aria-pressed` or `aria-checked` as appropriate; `aria-controls`/`aria-expanded` for the existing inline detail and `aria-live=polite` for dynamic confirmations if needed. Do not nest buttons. Decorative scene images have empty alt where adjacent live text identifies them. Locked tiers retain their current conveyed status and gating.
- Keep text legible on every texture with separate opaque text panels, not an overlay on busy art. Test at 320, 375, 414, 768 and 1440 CSS px in portrait/desktop at typical zoom, plus keyboard navigation, focus, reduced motion and mobile safe areas.
- Confirm all 30 form tiles render the correct sprite (Cat/Otter examples are not new art), correct stage label and existing milestones; no 404s; no text/cutoff; no horizontal overflow; no disappearance on evolution. Reopen actual saved Solo and Buddy adventures at each attained stage, including River Guardian and equipped backdrop/costume. Test create Solo, create Buddy, joined reader and host flows; clicking adjacent cards updates the same preview and create button (and doesn't create twice). Preserve all Firebase, progression, animation, shop and hub behavior.
- No new paid service, hosted dependency, API, subscription or Firebase billing plan. No deployment or changes to `main` / `index.html` from this design branch. Integrate only from latest test build, `index(1).html`, after reconciling any newer Pro changes.
