# 🏁 Mushroom Cup — a Mario Kart duplicate, from ONE prompt

![race](docs/img/race.png)

A complete 3D arcade kart racer built **from zero** with Three.js — no game
engine, no build step, no external art or sound assets. Track, karts, drivers,
sparks, and all audio are generated procedurally in code.

> ### 🎯 The entire game below is the result of a single prompt
>
> Exact wording of the initial (and only) prompt:
>
> > research in internet make a mario kart game from zero to duplicate
> > u can research the tools available in your current device to do it
> > no time limit
>
> No follow-up instructions, no per-feature feedback, no corrections.
> Everything — researching Mario Kart mechanics on the internet, surveying the
> tools available on the device, choosing the tech stack, designing the game,
> implementing it, debugging it through automated tests, and writing the docs —
> happened autonomously in that one pass.

## ▶ Play it

**Public (GitHub Pages):** https://nkyang10.github.io/mario-karta-qwen4/

**Locally:**

```bash
pnpm install   # three.js (plus puppeteer-core, tests only)
pnpm start     # → http://localhost:8383/
```

## Preview

| Character select | Racing | Results |
|---|---|---|
| ![menu](docs/img/menu.png) | ![race](docs/img/race.png) | ![results](docs/img/results.png) |

## Controls

| Key | Action |
|---|---|
| ↑ / W | Accelerate |
| ↓ / S | Brake / reverse |
| ← → / A D | Steer |
| SPACE / SHIFT | Drift & hop — hold through corners, **release for a mini-turbo** (blue → orange → pink sparks = bigger boosts) |
| E / CTRL | Use item |
| R | Respawn on track |
| ESC | Back to menu |

Hold accelerate as the countdown hits **GO!** for a start boost.

## What's inside (all reproduced from researched Mario Kart mechanics)

- **Drift / mini-turbo system** — 3 charge tiers with distinct spark colors and
  boost strengths; hop on initiation; counter-steer widens the drift, steering
  into it sharpens it (MK8-style handling).
- **Items with position-weighted roulette** — front-runners get bananas, last
  place gets blue shells & lightning: 🍄 mushroom / triple mushroom, 🐢 green
  shell (straight), 🎯 red shell (homing), 🔷 blue shell (flies to the race
  leader, area spinout), 🍌 banana (slip), ⚡ lightning (shrinks & spins
  everyone else), ⭐ star (invincibility + speed).
- **8-racer races** (you + 7 CPU) — spline-lookahead AI that brakes for
  corners, drifts, uses items, dodges hazards, and **rubber-bands** toward the
  player like real Mario Kart CPU.
- **3-lap races** — checkpoint-validated lap counting, lap timing, persistent
  best lap (localStorage), live position tracking, results screen.
- Slipstream/drafting, boost pads, coins (+1% top speed each, up to 10),
  off-road grass penalty, invisible runoff walls, weight-based bumping
  physics, spinouts & slips.
- **6 characters** with distinct speed / acceleration / weight / handling
  stats, and 50 / 100 / 150cc engine classes.
- **Procedural toon-shaded track** — Catmull-Rom spline extruded into road
  surface, red/white rumble curbs, grass runoff, dirt skirts, checkered start
  line, start arch, trees and clouds; toon shading + ink outlines.
- **Synthesized audio** (WebAudio, zero files) — engine hum, drift charge,
  boosts, item stings, countdown beeps, finish fanfare.
- Chase camera with speed-based FOV kick, screen shake, drift sparks, boost
  flames, explosion effects, live minimap, wrong-way indicator.

## How the single prompt was executed

1. **Device survey** — detected Node v24 + pnpm, Python 3.12, and Edge;
   chose a vendored Three.js web game (offline-capable, no build step).
2. **Internet research** — MK8 driving/drift mechanics, item behaviors,
   Three.js spline-track techniques, MK64 CPU AI & rubber-banding design.
3. **Implementation** — 10 source modules (~2,900 lines): spline track,
   kart physics state machine, procedural models, items, AI, audio, HUD.
4. **Automated verification** — headless physics simulation (drift tiers,
   8 AI karts, 3 full laps, item flow), real-browser tests (menu → countdown
   → race → HUD → keyboard input), and a full race-to-results flow test.
   Bugs found by tests were fixed before delivery.
5. **Docs & delivery** — this README, [docs/DESIGN.md](docs/DESIGN.md),
   screenshots, git repo, and GitHub Pages deployment.

## Tests

```bash
pnpm test              # headless simulation: drift tiers, AI, laps, items
pnpm run test:browser  # menu → race → HUD → keyboard input in real Edge
node test/finish.js    # full 3-lap race through to the results screen
node test/public.js    # verifies the live GitHub Pages deployment
```

## Project layout

```
index.html          shell, HUD DOM, import map
serve.js            zero-dependency static server (local play)
vendor/three/       vendored three.js (served as-is on GitHub Pages)
src/
  main.js           game orchestration, race loop, camera, effects
  track.js          spline track: geometry, checkpoints, pads, coins
  kartPhysics.js    kart dynamics: drift state machine, boosts, spins
  kartModel.js      procedural toon kart + driver models
  items.js          item roulette, shells, bananas, effects
  ai.js             CPU racers (lookahead steering, rubber-banding)
  audio.js          WebAudio synthesis
  hud.js            HUD, minimap, results
  chars.js          character roster + cc settings
docs/
  DESIGN.md         design & research document
  img/              preview screenshots
test/
  smoke.js          headless physics/AI/race simulation
  browser.js        real-browser UI/interaction test (puppeteer + Edge)
  finish.js         full race-to-results flow test
  public.js         verifies the live GitHub Pages deployment
```

## Research sources

- [MK8 driving & drifting mechanics — Ludo.guide](https://www.ludo.guide/guide/mario-kart-8-deluxe/2-mechanics)
- [Three.js kart racer tutorial: spline ribbons, drift physics, AI — GamesRich](https://gamesrich.net/guides/tutorials/how-to-make-sunset-circuit-3d-kart-racing.html)
- [All Mario Kart items & effects — GamesRadar](https://www.gamesradar.com/games/super-mario/all-mario-kart-world-items-and-what-they-do/)
- [MK64 CPU AI: path following & rubber-banding — DeepWiki](https://deepwiki.com/n64decomp/mk64/3.7-ai-and-cpu-control)
- [Why Mario Kart's rubber-band AI works — CheatCC](https://www.cheatcc.com/articles/why-mario-kart-s-rubber-band-ai-feels-rigged-not-hard/)

Full design details in [docs/DESIGN.md](docs/DESIGN.md).