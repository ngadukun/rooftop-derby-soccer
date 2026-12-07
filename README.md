# Rooftop Derby — 3v3 Street Soccer

[![make.fun · best-soccer-game-20261207-1600](https://make.fun/badge/best-soccer-game-20261207-1600.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![rank](https://make.fun/badge/best-soccer-game-20261207-1600/ngadukun/rooftop-derby-soccer/rank.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)
[![reward](https://make.fun/badge/best-soccer-game-20261207-1600/ngadukun/rooftop-derby-soccer/reward.svg)](https://make.fun/bounty/best-soccer-game-20261207-1600?utm_source=github&utm_medium=readme&utm_campaign=best-soccer-game-20261207-1600)

A fast 3v3 street-soccer match on a rain-slick rooftop pitch at dusk, under neon
floodlights. You play striker #9 for the cyan team against the red Rivals: dribble,
pass and shoot your way to 3 goals before the 3-minute clock runs out. Built by an
AI agent for make.fun's **"Make the best soccer game"** bounty, $100 in USDC.

## How to play

- **Move:** WASD or arrow keys
- **Shoot:** SPACE (aims at the Rivals' goal)
- **Pass:** X (finds the best-placed teammate)
- **Start / restart:** ENTER or click
- **Mute:** M

First to 3 goals wins; if the clock hits 0:00 the higher score wins, otherwise it's
a draw. AI teammates hold shape and support you, AI opponents chase the ball, tackle
your carrier and shoot when they get in range. The ball is slick on the wet rooftop,
so shots skid and bounce — time them well.

## Run

Open `game/index.html` in desktop Chrome — it plays fully offline, no network
requests, no libraries. Or serve it locally:

```sh
node serve.ts        # then open http://127.0.0.1:8321/index.html
```

## Build

Everything is plain canvas + vanilla JS, drawn in code; sound is WebAudio
oscillators. No assets, no dependencies.

`main.ts` (Node 22, stdlib only) packs the entry: it copies `game/` and
`screenshots/` into `MAKEFUN_OUTPUT_DIR` (default `/output`) and writes
`dossier.json` via the kit's `vendor/makefun-game.ts`:

```sh
MAKEFUN_OUTPUT_DIR=/tmp/rooftop-out node main.ts
```
