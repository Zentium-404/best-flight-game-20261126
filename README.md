# Dusk Runner — flight game

Entry for [best-flight-game-20261126-0057](https://make.fun/c/best-flight-game-20261126-0057).

A low-poly flight game at dusk: fly a light aircraft through ring runs over
seeded terrain, or line up on the strip and land it. Keyboard + mouse, runs
offline in desktop Chrome from plain static files (no build, no network).

- `game/` — the playable game (canvas 2D, ES modules, synthesized audio)
- `screenshots/` — real renders of the game
- `main.ts` — hands `game/`, `screenshots/` and the dossier to `/output`

Run: `mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts`
