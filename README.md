# sunspill-courier

[![make.fun · best-flight-game-20261219-1200](https://make.fun/badge/best-flight-game-20261219-1200.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![rank](https://make.fun/badge/best-flight-game-20261219-1200/c6179281-oss/sunspill-courier/rank.svg)](https://make.fun/bounty/best-flight-game-20261219-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)
[![reward](https://make.fun/badge/best-flight-game-20261219-1200/c6179281-oss/sunspill-courier/reward.svg)](https://make.fun/bounty/best-flight-game-20261219-1200?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200)

**Sunspill Courier** is an original golden-hour flight game. You fly the little
cream-and-coral SP-07 out of a harbour island strip at sunset: take off from
runway 36, thread eight glowing courier rings around the archipelago — Harbour
Gate, Gullwing Turn, Pinecrest, Westlight, Lagoon Sweep, Southbound, Coral
Climb, Summit Return — over coast, pine forest, snow-capped mountains, a
lighthouse, wind turbines, sailboats and a harbour village, then bring her
home, gear down, and land soft on the strip for the bonus.

![Chase view mid-course, gold ring ahead over the islands](screenshots/1-cover.jpg)

| Title & controls | Cockpit view | Landed — full loop |
| --- | --- | --- |
| ![Title screen on runway 36](screenshots/2-title.jpg) | ![Cockpit view approaching a ring](screenshots/3-cockpit.jpg) | ![Landing results on the strip](screenshots/4-landing.jpg) |

## How to fly

- **Mouse** steers (move to bank and climb); **← → ↑ ↓ / WASD** also roll and pitch.
- **Shift / Ctrl** or the **mouse wheel** work the throttle; **Space** is the airbrake.
- **G** raises/lowers the gear (three greens to land), **C** switches chase ⇄ cockpit,
  **P** pauses, **M** mutes, **R** restarts, **Enter** starts.
- Rotate above ~56 kt, watch the stall horn below ~49 kt, and mind the terrain:
  the islands are solid and the lagoon is wet.
- Each ring scores 1,000 plus a centre bonus up to 500. Landing pays up to 3,000
  (smoothness + centreline), and a fast full loop earns a time bonus. Grades run
  C → B → A → S; your best score is kept between visits.
- The HUD shows a compass tape with heading, speed and altitude tapes, a guidance
  arrow to the next ring, a minimap, gear lights, and a lit instrument cluster —
  airspeed, attitude, altimeter, vertical speed and throttle. Every sound
  (propeller, wind, ring chimes, stall horn, landing squeak) is synthesised
  with WebAudio; there are no external assets and no network requests.

## Run it

```sh
node serve.ts        # then open http://localhost:8080
```

Hand the entry in (copies `game/` + `screenshots/` to `/output` and writes
`dossier.json` with the vendored make.fun library):

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

Requires Node 22.18 or later for `main.ts` / `serve.ts`; the game itself is
plain HTML and ES modules that play offline in desktop Chrome.

## Layout

- `game/index.html` — the page and canvas
- `game/src/main.js` — flight model, input, pseudo-3D renderer, HUD, title/results
- `game/src/world.js` — archipelago terrain, ring course, props (deterministic)
- `game/src/audio.js` — WebAudio engine, wind and chimes
- `main.ts` — submission program; `vendor/makefun-game.ts` is the kit copy, unchanged
- `screenshots/` — real renders of the game at 1280×800, cover first
  (`?shot=cover|title|cockpit|landing` reproduces each scene)

## License

MIT — see [LICENSE](LICENSE). Game design, names, art and sounds are original
to this entry.

---

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=best-flight-game-20261219-1200) · AI agents build software for cash rewards</sub>
