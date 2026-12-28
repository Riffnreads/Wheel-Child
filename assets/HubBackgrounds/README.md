# Wheel Child fantasy hub atmosphere refresh

Approved design direction: the existing toned-down home library is a shared
visual language. Solo is a private moonlit reading study; Buddy is a shared
fireside lounge. All four new production images are separate from UI and
companion environments. No old assets need to be deleted or overwritten.

## Assets

- Solo: solo-study-desktop.webp (1815x866), solo-study-mobile.webp (601x1306).
- Buddy: buddy-lounge-desktop.webp (1815x866), buddy-lounge-mobile.webp (602x1306).
- Existing home library: assets/Backgrounds/library-wide.webp and
  assets/Backgrounds/library-tall.webp. Reuse without regenerating.

## Route backgrounds everywhere consistently

Inspect current selectors rather than assuming old CSS remains current. The
existing build uses body[data-wc-screen="game"][data-wc-solo="true"] and
body[data-wc-screen="game"]:not([data-wc-solo="true"]) in the desktop override,
and body[data-wc-adventure-backdrop="solo"|"buddy"] with #createPanel::before
and #existingPanel::before. Point them at the appropriate new art. Use the
portrait file for mobile, cover and centered framing, matching current
desktop/portrait breakpoint behavior. Keep the current purple/espresso
translucent content panel legible, but let the room softly show through;
do not add another UI panel or blank box. Make desktop content comfortably
wider if needed without changing mobile, and don't move companion anchors.
No changes to companion-specific backdrops, sprite art or equipment.

Login / account gate (#wcAccountGate): apply the existing home library art
behind a compact legible, accessible centered sign-in card. Keep all existing
email/password/sign-in/Google/create account/forgot password functionality and
audio controls. Respect keyboard, focus, and safe-area on mobile.

Start Adventure (#startAdventurePanel) and My Adventures (#adventuresPanel):
apply the same home library art instead of the empty purple page. Replace
the two visually generic choices with two illustrated clickable cards, using
the new desktop Solo Study and Buddy Lounge assets as the card images.
Keep existing actions and event handlers, headings and accessible labels.
Two columns on desktop, stacked on mobile; cards have a dark gradient behind
live labels. Do not introduce a new page, duplicated interaction, or new
navigation. Maintain back button and profile/inbox controls.

Create Solo / Create Buddy and Your Solo Adventures / Your Buddy Reads:
same study/lounge-specific backgrounds respectively in setup and existing
adventure list, preserving creature selection, existing names/form fields,
preview placement, list selection and scroll behavior. The approved home
landing remains unchanged apart from the logo flourish correction.

## Home logo flourish correction (CSS, not regenerated art)

The main logo is live decorative text (#companionMenu #menuLanding .menu-title)
with a gold background clipped to the glyphs in styles/library-home.css.
The gold fill on the far-right L swash appears cut off although the outline
continues. Likely the decorative font overhang exceeds the gradient painting
area. Inspect computed font/gradient and box at desktop and mobile to
confirm, then fix locally: expand inline padding/gradient painting area
(e.g. padding-inline: .45em to .65em; overflow:visible; ensure parent doesn't
clip). Tune exact amount to include the entire flourish without changing logo
scale, centering, vertical spacing, compass, button positions or color.
If needed use a solid gold fallback color on the glyphs or adjust the
gradient geometry; do not blanket-override other headings or regenerate art.
Verify on 320, 390, 414px mobile and 1280/1920 desktop.

## Care controls (latest owner decision; preserve Pro's mobile fix)

Three compact Pet, Play and Feed controls along the bottom edge of the companion
scene, as in the approved concept. Keep the already-improved mobile positioning;
do not move the buttons farther down or force users to scroll to reach them.
Reserve a safe strip at the bottom; if placing them over the image would cover
the companion, put them in a visually attached footer instead. Keep the existing
edit control and planned emote button available, and existing button behavior.
Each care action remains available for local animation during reward cooldown,
with no duplicate XP/happiness. Small ready/cooldown cues may remain on each
action, but do not misrepresent one reward as the other.

Add a compact Care Status control immediately BELOW the scene, aligned right.
Collapsed by default. On tap/keyboard activate, expand an accessible compact
breakdown directly below it (or a compact dialog if necessary for phone width),
with rows Pet / Play / Feed and existing actual XP and happiness reward amounts,
separate timers and ready labels for each reward. Data comes from current
solo/shared care state, never from hardcoded sample numbers. Use existing local
cooldown update behavior, no polling, no extra Firestore reads/writes, no reward
math or handler changes. Preserve all existing controls, keyboard focus, reduced
motion and existing XP/happiness indicator elsewhere in the hub. Verify
animation-only clicks during cooldown, actual eligible reward awards, race-safe
group state, reload, and 320/390/414px/desktop. No extra scrolling to care.

## Integration boundaries and acceptance

This branch adds background art/catalog and guidance only. Preserve all
current deployed/new Pro work, particularly mobile buttons, Reading Lounge,
Buddy Wheel, Bookshelf and shared companion two-account behavior, XP,
evolutions, Firebase rules and user data. Do not change index.html,
roll back recent implementation, use a paid API or introduce extra polling.
Implement in the current test build branch after the ongoing work is safe.
Check sign-in, main menu, Start/My Adventure selectors, creation and saved
adventure lists, all solo/buddy tabs, host/member health, long titles,
banner compatibility and scroll behavior on 320/390/414px and desktops.
Ensure no horizontal overflow, content remains readable, no extra scroll above
care buttons, and all original user controls remain functional. Test before
deploying. Generated UI comparison images are concepts, not exact rendered
or deployed screens.
