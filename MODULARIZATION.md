# Development build map

## Review handoff

Branch `codex/extract-styles` starts from Deployment 283 at `0b824b9`. It extracts character art, Otter interactions and evolution, profile settings, shop and title code into six scripts and two stylesheets. Deployment 284 remains next for shared happiness synchronization.

The test entry point is [index(1).html](https://riffnreads.github.io/Wheel-Child/index%281%29.html). The hosted URL does not select this branch. Verify the branch offline at `http://127.0.0.1/Wheel-Child/index%281%29.html` using the check below.

The original HTML was reconstructed byte for byte. All 44 scripts passed syntax checks. Offline Chromium matched sign-in text, selected globals, local stylesheet rules and button geometry at 1280 and 390 pixels. Authenticated gameplay and Firebase persistence remain unverified.

Serve `index(1).html` from the same directory as `scripts/`, `styles/` and the existing assets. Copying the HTML alone no longer works. Leave the live prototype `index.html` alone.

The baseline at `0b824b9` has 42 classic scripts, two modules and 133 inline style blocks. Search by element ID or global name since several large blocks occupy a single line.

| Area | Location and dependencies |
| --- | --- |
| Startup and layout | Inline session flags run during parsing. Most CSS stays inline, including later mobile and desktop overrides. The shop and painted title stylesheets keep their cascade positions. Their only CSS URL is embedded image data. |
| Character art | `scripts/character-art.js` publishes `window.WheelChildArt` before inline companion rendering. |
| Shop and title | `scripts/shop.js` handles shop initialization and clicks. `scripts/title-atmosphere.js` binds the title canvas and visibility events. |
| Otter | `scripts/otter-interactions.js` preloads document-relative images. `scripts/otter-evolution.js` listens for render and storage changes. The inline game loop still owns save and stage reconciliation. |
| Profile | `scripts/profile-settings.js` uses the overlay DOM, avatar events, dialog helpers and account globals. Later inline navigation patches still run after it. |
| Accounts and Buddy Read | Inline modules `wcFirebaseAccountModule` and `wcSocialV2` retain their imports and deferred execution. Later classic scripts handle Hub and tutorial UI. |

Keep classic scripts synchronous at their existing tags. Moving them to modules, bundling or adding async/defer would require separate timing checks.

## Verify this extraction

Run `python3 tools/check_extraction.py` from the repository root with the baseline commit available, Node, Python Playwright and Chromium installed. The byte comparison is specific to this refactor. Future intentional edits require a new baseline. The offline browser serves only the document and extracted files. Remote styles are compared by URL. This checks initial rendering without testing authenticated flows, real asset delivery or persistence.
