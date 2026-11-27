# Dusk Runner — Flight

A single-seat flight game in the browser: a chase camera follows a low-wing aircraft over a
dusk-lit heightfield — sea to the west, hills and mountains inland — with a full instrument
HUD, synthesized engine audio, and three missions that each ask something different of the
pilot. Canvas 2D only, no dependencies, no network: the folder `game/` is the whole game and
`game/index.html` plays offline in a desktop Chrome.

## The three sorties

- **Ring Circuit** — thread seven standing rings laid out across the hills. Rings alternate
  low and high, so the run is a rhythm of dives and climbs; missing the corridor wastes
  speed, and speed is lift.
- **Touchdown** — a straight-in landing from a full stop-start: set up the approach, hold the
  glide to the piano keys, flare onto the strip and roll to a stop. Come in hot or crooked
  and the gear digs.
- **Low Pass** — cross the inland waypoint below its ceiling before the fuel runs out. The
  direct route climbs over a ridge; the smart one reads the terrain and ducks through the
  low ground.

Throttle, pitch, roll and rudder all matter because the flight model does: lift scales with
airspeed, sinking below the flying speed puts you in the mush (the nose drops, the stall
horn argues), ground contact at speed is a scrape that costs the airframe, and only a slow,
level touchdown on the strip counts as landed.

## Controls

| Input | Action |
|---|---|
| W / S | Throttle up / down |
| Arrow up / down | Pitch |
| Arrow left / right (or Q/E) | Roll |
| A / D | Rudder (ground steering) |
| P | Pause |
| Space | Restart / back to the flight line |

## Deterministic screenshot mode

`game/index.html?shot=start|play|end&seed=N` stages one of three scenes — flight line,
mid-sortie ring chase, landing debrief — and flies the autopilot for a fixed number of
simulation steps before painting a single frame. Same seed, same pixels: the shots are
how the build is checked without a human at the stick.

## Layout

- `game/index.html` — page shell; loads the modules below as ES scripts.
- `game/src/config.js` — every tunable in one file: view size, flight model, runway,
  rings, missions, dusk palette.
- `game/src/random.js` — seeded PRNG (kept from the starter kit).
- `game/src/input.js` — keyboard state, throttle axis, control-surface deflections.
- `game/src/world.js` — seeded heightfield, runway, rings, waypoint, buildings, and the
  flight model: one `step(dt)` from controls to position, damage and outcomes.
- `game/src/render.js` — the pseudo-3D chase view: camera projection, sky and sun,
  shaded terrain quads, runway, rings, buildings, and the aircraft silhouette.
- `game/src/hud.js` — instrument stack: speed and altitude tapes, compass strip,
  throttle and fuel bars, damage, stall horn, ring marker.
- `game/src/missions.js` — mission definitions and the win/lose verdict per sortie.
- `game/src/audio.js` — WebAudio engine hum that tracks RPM, stall warning, no audio files.
- `game/src/main.js` — game states (title / play / paused / debrief), restart flow, the
  screenshot hook, and the overlay panels.
- `game/src/shots.js` — deterministic scenes for `?shot=`: stage the world, fly the
  autopilot, resolve the screen.
- `main.ts` — build entrypoint: copies `game/` plus the screenshots into the output
  directory and writes `dossier.json` via `vendor/makefun-game.ts`.
- `serve.ts` — tiny static server for local play (`node serve.ts --port 8199`).
