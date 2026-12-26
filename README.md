# BAJK — Bratislava Cycle Rush

**Play now: https://bardulah.github.io/bratislava-cycle/**

![Old Town](docs/old-town.png)

A pseudo-3D endless cycling game through Bratislava, Slovakia. Ride from the
cobblestones of Staré Mesto, along the Danube embankment past the UFO bridge,
through Petržalka's paneláky and Sad Janka Kráľa, up the castle hill, and out
to Devín at the Danube–Morava confluence — then loop again, faster, at night.

Everything is procedural: all art is drawn in code onto canvases, all audio is
synthesized with WebAudio. No image or sound assets, no dependencies, no build
step. Vanilla ES modules + Canvas 2D.

## Run it

```bash
cd bratislava-cycle
python -m http.server 8080     # or: npm run serve
# open http://localhost:8080
```

ES modules require serving over HTTP (opening index.html via file:// won't work).

## Controls

| Key | Action |
|---|---|
| ← → / A D | Steer |
| ↑ / W | Sprint — drains stamina faster at speed; at zero you're exhausted until it recovers to 30% |
| ↓ / S | Brake |
| Space | Bunny hop — clears potholes, rails, cones, animals |
| Shift (hold) | Wheelie — charges boost, earns style points, less grip |
| B | Ring bell — pedestrians and dogs jump aside |
| C | Photo mode — capture a landmark when the prompt appears |
| F | Cycle photo filter (Original → Noir → Sepia → Sunset → Slovak) |
| P / Esc | Pause |
| M | Mute |

**Gamepad** (Gamepad API, auto-detected): left stick steers (radial deadzone),
A = hop, B = bell, X = wheelie, RT = sprint, LT = brake, Start = pause,
D-pad steers. Hop presses are buffered for 0.12 s — press slightly before
landing and you still hop.

Touch screens get on-screen buttons automatically (steer, hop, sprint, wheelie,
bell, brake).

## How to score

- **Pedal feel**: every stroke delivers a power pulse (acceleration surges with
  cadence), sprinting puts you out of the saddle with a side-to-side rock, and
  the drivetrain hum pulses with each stroke. Sprint smart: stamina drains
  faster at speed and recovers faster when you ease off — hit zero and you're
  **exhausted** (blinking red bar) until it recovers to 30%. Halušky can break
  exhaustion early.
- **Near-misses** at speed build a combo multiplier up to **x8** — keep it alive.
- **Trick chains**: link named tricks (Manual → Air → Close Call → Draft → Photo)
  within 2.5 s of each other. Each link adds +25% to the chain multiplier, up to
  **x2.5** — the HUD shows the chain and its draining timer. Crashing breaks it.
- **Ghost racer**: your best run is recorded (10 Hz pose samples) and replayed
  as a translucent hologram rider on your next ride. The HUD shows the live gap
  (`GHOST +12 m`); pass its final distance to beat it (+200 pts and the
  Ghost Buster achievement). The ghost saves automatically when you go furthest.
- **Rail grinds**: hold **Shift** over tram rails at speed — sparks fly, points
  tick in (60/s × multiplier), and "Grind" links into your trick chain.
- **Time Attack** (main menu): a fixed 3 km sprint against the clock. Checkpoint
  splits every 500 m compare against your best run; medals at 4:00 (gold),
  4:30 (silver), 5:20 (bronze). Your best time and splits persist.
- **Photo mode**: when a landmark prompt appears, press **C** — time slows to
  0.25x, a viewfinder frames the shot, and the capture is saved to your
  **Photo Album** (gallery in the main menu) for +150 points.
- **Draft** behind vehicles, **wheelie**, and clean **hops** over obstacles all
  earn points and charge the boost meter (fires automatically when full).
- Pickups: **bryndzové halušky** (stamina + small heal), **fridge magnets**
  (currency for the garage), **slivovica** (fast but wobbly — risky).
- **Night** rides score x2, **fog** x1.5. District bonuses, the castle summit
  (+1000), and completed laps pay out big.
- Your **condition** bar is your life — trams hurt most. Rain lengthens braking
  and makes cobbles slippery; wind pushes you around on the embankment. Below
  25% a heartbeat kicks in, the screen pulses red, and time itself slows.

## Game feel

- **Hit-stop** on crashes (90 ms freeze) and **slow-motion** on death, big-combo
  near-misses, and photo mode.
- **Zoom punch**: the camera pushes in with speed and boost.
- **Input buffering**: hop presses up to 0.12 s early still fire on landing.
- **Lightning** strikes during heavy rain — a seeded jagged bolt, screen flash
  and thunder. **Shooting stars** at night, a **rainbow** when rain clears,
  **ripple rings** on the wet road.
- **Wet reflections**: neon and night glows mirror on the rain-soaked road.
- **Skid marks** and landing bursts when you hop or brake hard.
- **Adaptive music**: per-district themes gain intensity layers as you go
  faster and chain bigger combos — kick drum, hats and arpeggio fade in via
  smooth gain crossfades (vertical stem mixing); ambient birds/crowd/river
  mix in per district.
- **Fair difficulty director**: a smooth distance-based difficulty curve, spawn
  gaps floored by reaction time at your current speed, and a 150 m grace zone
  that thins traffic after every crash.
- **Photosensitivity mode** (Settings → Reduce flashing): caps all flash
  overlays and stills the critical vignette pulse (WCAG 2.3.1 aware).

## Progression

- Spend magnets in the **Garage** on 5 bikes with different handling
  (city, road, e-bike, BMX, and the golden Tatra Legend — also unlocked free
  at 50 km lifetime), plus **upgrades**: 3 tiers each of top speed, handling
  and stamina per bike (150/400/900 magnets; stamina tiers also enlarge the
  sprint pool).
- **Daily Challenge**: a date-seeded run — same track, weather and traffic for
  everyone that day. Streaks are tracked.
- **Achievements**: 17 to unlock (first km, castle summit, 5-trick chains,
  tram dodging, night riding, photography, beating your ghost…) with toast
  notifications mid-run and a trophy screen in the main menu.
- **Photo Album**: every landmark capture is stored (up to 24) and browsable
  from the main menu. Press **F** while riding to cycle photo filters
  (Original, Noir, Sepia, Sunset, Slovak) — the filter is baked into the
  captured JPEG and shown in the gallery caption.
- Local leaderboard (top 5), lifetime stats, and settings persist in
  localStorage.

## The five districts

1. **Staré Mesto** — cobblestones, tourists, Čumil, Michael's Gate, St. Martin's
   Cathedral, the Blue Church, baroque facades, trams on Obchodná.
2. **Nábrežie** — fast Danube embankment, Most SNP (UFO bridge), Eurovea,
    crosswind gusts, fog off the river.
3. **Petržalka** — paneláky skyline, Sad Janka Kráľa park (trees, ducks,
    joggers), tram junctions, e-scooters.
4. **Hradný vrch** — the castle hill climb: gradient slows you, switchbacks,
    Slavín and Kamzík tower, big bonus at the summit.
5. **Devín** — sunset run along EuroVelo 6 to the Devín Castle ruin and the
    Danube–Morava confluence (water on both sides at the end).

Weather cycles clear → wind → rain → fog on a seeded timer; a full day–night
cycle takes 4 real minutes. Heavy rain brings lightning and thunder.

## Project layout

```
index.html            screens + HUD markup
css/style.css         UI styling
js/core/              utils, seeded RNG, storage, input, audio synth, game loop
js/render/            road math, procedural sprites, sky, particles, player, renderer
js/game/              bikes, districts, world gen, player physics, scoring, weather, achievements, ghost racer, difficulty director, upgrades, grind, time attack, state
js/ui/                HUD controller, screen manager
js/main.js            bootstrap & wiring
test/                 node test suites (see below)
```

## Tests

```bash
npm test              # both suites
npm run test:unit     # 257 logic tests across 10 files: smoke (88), ghost (9),
                      # director (25), audio intensity (21), input/gamepad (34),
                      # sky FX (10), upgrades (26), grind (11), time attack (18),
                      # photo filters (15)
npm run test:browser  # 27 end-to-end tests: boots the real game in jsdom +
                      # node-canvas, clicks through menus, rides, pauses, results,
                      # achievements/gallery screens, photo capture e2e, ghost
                      # save -> replay -> HUD gap e2e, garage upgrade purchase,
                      # and Time Attack mode start
node test/tour.mjs    # renders 13 screenshots (5 districts + night/rain/fog/
                      # lightning bolt/photo mode/critical vignette/ghost/
                      # rainbow) into tour/
```

`test/browser.test.mjs` and `test/tour.mjs` need the dev dependencies
(`npm install`): jsdom and node-canvas. The game itself needs nothing.

## Notes

- The game loop auto-pauses when the tab is hidden (visibilitychange).
- `prefers-reduced-motion` is respected for UI animations; screen shake and
  speed lines can be disabled in Settings.
- Debug handle: `window.__bajk` exposes { game, renderer, store, audio }.
