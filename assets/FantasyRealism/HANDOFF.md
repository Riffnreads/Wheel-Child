# Fantasy sprite overhaul - approved asset handoff
Chris approved the Fantasy-only handoff on December 29. This branch is asset-only, not a deployment. No future genre assets or app/runtime/Firebase changes are included.

The 11 original, exact Library ZIPs (including the integration guide) are stored as fixed-size binary parts to preserve byte-for-byte archives. All archive and part hashes are in package-index.json. All JSON/text manifests and integration guide contents are available directly in Manifests/ for inspection.

Run from checkout root:
`python3 assets/FantasyRealism/unpack.py --output /tmp/wheel-child-fantasy-approved`

Use the extracted folders, never merge archives' generic sprites and manifest paths blindly. See Manifests/integration-guide/README.md and companion-art-map.json. The guide's older hold/candidate status is historical: Chris has now authorized handoff, but not a direct merge or deployment by Plus. Pro should wire actual files in the latest test build through the shared art resolver and verify all 559 art positions, every consumer including the 22 existing evolution cinematics (including both distinct Mythic finales), cache/version behavior, responsive ground anchors, wardrobe persistence, saved adventures, avatar icons, tutorial/Atlas runner, and unchanged gameplay. Retain old assets for safe rollback and preserve index.html, Firebase/free tier, data and existing progress. Use the latest app state as the base, not this branch's code snapshot.

No generated composite from preview sheets should be used as an app asset.
