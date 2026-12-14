# Design & Research Document — Mushroom Cup

## 0. Origin

This project was produced from a **single prompt**, with no further human
input. Exact wording:

> research in internet make a mario kart game from zero to duplicate
> u can research the tools available in your current device to do it
> no time limit

Everything below describes what that one prompt produced: the research, the
design decisions, and how each Mario Kart mechanic was reproduced.

## 1. Device survey (tool selection)

The prompt explicitly asked to research the tools available on the device.
Findings and decisions:

| Found on device | Decision |
|---|---|
| Node.js v24 + pnpm | Use Node for tooling and a zero-dependency static server |
| Microsoft Edge (Chromium) | Target browser; used headless for automated testing |
| Python 3.12 | Not needed for the final build |
| No game engine installed | Build on **Three.js** (vendored locally, ES modules, import map) |

Result: a static web game — no build step, works offline, deployable to
GitHub Pages as-is.

## 2. Researched mechanics → implementation

| Mario Kart mechanic (researched) | Implementation in this game |
|---|---|
| Drift with hop, 3-tier mini-turbo (blue/orange/pink sparks), release = boost ([Ludo.guide](https://www.ludo.guide/guide/mario-kart-8-deluxe/2-mechanics)) | `kartPhysics.js` drift state machine: charge tiers at 0.65/1.9/3.4s; boosts 8/11.5/15 m/s extra top speed for 0.75/1.05/1.45s; steering into drift sharpens, counter-steer widens; drift breaks off-road |
| Start boost by holding accelerate at the countdown ([Ludo.guide](https://www.ludo.guide/guide/mario-kart-8-deluxe/2-mechanics)) | Accelerate held at GO grants a 9.5 m/s, 0.95s boost |
| Items by position: leaders get junk, trailers get blue shell/lightning ([GamesRadar](https://www.gamesradar.com/games/super-mario/all-mario-kart-world-items-and-what-they-do/)) | `items.js` weighted roulette tables (front/mid/back buckets); roulette animation before granting |
| Mushroom = instant boost; triple = 3 charges | `applyBoost(9, 0.95s)`, charge counter in HUD |
| Green shell straight, red shell homes on kart ahead, blue shell targets the leader and explodes in an area | `items.js` projectiles: red steers toward the next kart in race order; blue ignores obstacles, detonates on the leader with a 9.5m spinout radius |
| Banana causes a slip | `slip()`: 1.0s reduced grip/speed |
| Lightning shrinks & spins all other racers, strips items | `applyLightning()` on every other kart |
| CPU AI: spline lookahead steering, corner speed management ([MK64 DeepWiki](https://deepwiki.com/n64decomp/mk64/3.7-ai-and-cpu-control)) | `ai.js`: lookahead distance scales with speed, racing-line bias into corners, curvature-based braking, drift initiation/hold logic |
| Rubber-banding AI ([CheatCC](https://www.cheatcc.com/articles/why-mario-kart-s-rubber-band-ai-feels-rigged-not-hard/)) | AI top speed scales with the progress gap to the player, clamped −12%..+20%, scaled by cc class |
| Spline-extruded track ribbons, toon shading, chase camera with FOV kick ([GamesRich tutorial](https://gamesrich.net/guides/tutorials/how-to-make-sunset-circuit-3d-kart-racing.html)) | `track.js` Catmull-Rom loop (1,624m, 1,200 samples) extruded into road/curb/runoff/skirt ribbons; `MeshToonMaterial` + inverted-hull outlines; camera lerp + speed FOV |
| Drafting/slipstream | Within 3–12m behind a kart and <2.8m lateral → +11% top speed after 0.5s |
| Off-road penalty, runoff walls | >0.6m past the curb → 42% top speed; clamped at runoff edge (12.5m from centerline) |
| Bumping/jostling by weight | Circle collisions; separation impulse split by weight stats; star/boost carriers shove others into spinouts |
| Coins | 26 coins per lap; +1% top speed each (max 10); respawn after 10s |
| Checkpoint-validated laps | 8 checkpoints must be hit in order before a start-line crossing counts |

## 3. Physics constants (tuned through simulation)

- Base top speed: 26 / 30 / 34 m/s for 50/100/150cc (× character speed stat,
  × coins, × star/shrink/slip modifiers, × AI rubber-band).
- Acceleration 19 m/s² × character accel; brake 26 m/s²; coast 6 m/s².
- Steering: yaw rate ∝ steer × handling × speed-grip (full grip at 9 m/s).
- Drift: fixed 1.55 rad/s turn in drift direction ± 0.95 rad/s steer input;
  lateral slide 17% of speed outward.
- Average simulated AI lap time: ~59s on a 1,624m track (validated in
  `test/smoke.js` over 320 simulated seconds, 8 karts).

## 4. Items table (weights per position bucket)

| Item | Front (1–2) | Mid (3–6) | Back (7–8) |
|---|---|---|---|
| Banana | 30 | 18 | 6 |
| Green shell | 30 | 22 | 6 |
| Mushroom | 25 | 24 | 16 |
| Red shell | — | 16 | 14 |
| Triple mushroom | 5 | 10 | 16 |
| Blue shell | — | 5 | 20 |
| Lightning | 5 | 5 | 14 |
| Star | 5 | — | 8 |

## 5. Architecture

```
index.html ── import map ──> vendor/three (three.module.js + three.core.js)
     └── src/main.js  (state machine: menu → countdown → race → results)
           ├── track.js        geometry + spatial queries (nearest sample, lateral offset, curvature)
           ├── kartPhysics.js  per-kart dynamics (pure logic, node-testable)
           ├── kartModel.js    procedural toon models
           ├── items.js        boxes, projectiles, effects
           ├── ai.js           CPU controllers
           ├── audio.js        WebAudio synthesis
           └── hud.js          DOM HUD + canvas minimap
```

Key design choices:

- **Kart state is pure logic** (`Kart` class has no DOM/WebGL dependencies),
  so the entire race can be simulated headless in Node — this is how the
  physics/AI bugs were found and fixed without a browser.
- **Track as a sampled spline**: every gameplay query (off-road, laps,
  checkpoints, AI steering, minimap) resolves against the same sample array,
  keeping geometry and logic consistent.
- **No assets**: textures (item-box "?" face) are canvas-generated; audio is
  oscillator/noise synthesis; models are primitive compositions.

## 6. Testing strategy (all automated, no human input)

1. `test/smoke.js` — headless: drift initiation/charge/release-boost;
   a 320s, 8-kart, 3-lap simulated race; assertions on NaN-freedom, finish
   counts, lap-time plausibility, item pickup/fire counts.
2. `test/browser.js` — puppeteer driving headless Edge: menu renders,
   START RACE begins the countdown, autopilot race progresses, HUD fields
   update, keyboard accelerate works, zero console/page errors.
3. `test/finish.js` — full autopilot race to the finish: results overlay,
   row count, RACE AGAIN restart.

Notable bugs these tests caught and fixed: fractional track indices in AI
curvature sampling, inverted drift counter-steer sign, AI releasing drifts
before charging, a Windows path-separator bug in the static server, and a
missing favicon 404.

## 7. Deployment

- **GitHub Pages**: `vendor/three/` is committed so the import map resolves
  on a static host; no server-side code required. Public URL:
  https://nkyang10.github.io/mario-karta-qwen4/
- **Local**: `pnpm start` → http://localhost:8383/