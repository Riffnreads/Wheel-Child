# Development build map

## Review handoff

Branch `codex/extract-styles` starts from Deployment 283 at `0b824b9`. It extracts character art, Otter interactions and evolution, profile settings, shop and title code into six scripts and two stylesheets. Shared happiness synchronization is numbered Deployment 286 (owner-corrected).

The test entry point is [index(1).html](https://riffnreads.github.io/Wheel-Child/index%281%29.html). The hosted URL does not select this branch. Verify the branch offline at `http://127.0.0.1/Wheel-Child/index%281%29.html` using the check below.

The original extraction at `cb8755d` reconstructed Deployment 283 exactly. Four subsequent mobile adjustments affect only the Stage 3 River Guardian.

1. `d4d6af2` set a 76% height, 82% width cap and 5% bottom margin through 600px.
2. `68817f1` lifted the sprite 15px.
3. `dda6512` set 73% height and a 25px lift through 375px.
4. `ce4f8de` increased that narrow-screen lift to 33px. Offline fixtures confirmed an 8px rise at 360px with identical 414px and 1280px screenshots relative to the preceding revision.

These are pre-merge checks. Confirm hosted delivery, authenticated gameplay and save persistence separately.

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

Run from the repository root with Git history, Python Playwright, Chromium and Node installed. Use normal Python with assertions enabled.

- `python3 tools/check_extraction.py` compares the working build against `0b824b9` plus the two exact approved CSS insertions pinned in the test.
- `python3 tools/check_extraction.py --historical` reads HTML and dependencies from `cb8755d` and compares against untouched `0b824b9`. It does not change the checkout.

Both require byte-for-byte reconstruction, 44 syntax checks and matching offline sign-in text, selected globals, stylesheet rules and button geometry at 1280px and 390px. Browser checks disable animations and transitions and wait for fonts before comparing static geometry. Only HTML and the eight local scripts and styles are served. Remote styles are compared by URL. Future intentional edits need an independently reviewed baseline.
