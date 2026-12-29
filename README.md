# HOLD'EM NOIR

Multiplayer no-limit Texas Hold'em. One Node server holds the authoritative game
state; the client is a single HTML file. Noir minimalist UI.

## Run

```sh
npm install
npm start          # http://localhost:3000  (PORT=3123 npm start for another port)
```

Open the URL, enter a name, create a table. Share the 5-letter code; anyone on
your network (or through a tunnel like `ngrok http 3000`) joins with it.

## Features

- Up to 10 seats per table, join by code
- Full no-limit rules: blinds, dealer button (heads-up handled), check / call /
  bet / raise / fold / all-in, min-raise enforcement, short all-in does not
  reopen betting, side pots, split pots with the odd chip going left of the button
- Bots with five distinct archetypes (GTO, bluff-heavy, tight-passive,
  calling station, hyper-aggressive) plus custom sliders. The brain has three
  layers: reads (every player's VPIP, PFR, aggression, fold rate, shove rate
  and bluffs shown), Bayesian ranges (each action re-weights all 1326 holdings
  for that opponent; equity is simulated against those ranges), and a psyche
  (tilt after bad beats, heaters, grudges, sunk-cost stubbornness, card-dead
  impatience, variable think time, rare misplays). Bluffs are rolled from fold
  equity vs break-even, initiative, position, scare cards and blockers; sizing
  and push/fold decisions scale with stack depth and M-ratio
- Tournament mode: blinds (and antes from level 4) rise every N hands, no
  rebuys, players are placed as they bust, standings when one player is left
- Settings drawer: 8 table themes (Noir, Light, Vegas, Monte Carlo, VIP Lounge,
  Oriental, High Roller, Classic Felt), custom accent/felt/background/card-back
  colours, sound packs (Classic, Casino floor and High roller from Kenney's CC0
  Casino Audio, Arcade synth via Web Audio) and per-event sound choice
- Live hand-strength readout under your seat from the flop on
- All-in runouts reveal hands with a live win-probability tag on every player,
  recomputed as each street lands (exact on the river)
- Learning mode (host toggle, "Learn" button): every player privately sees
  their equity vs the live opponents, pot odds, required equity, and a coach
  with three profiles (GTO / tight / aggro) that judges calls and reacts to the
  raise slider. Oversized low-equity raises get advised against with the
  fold-equity math spelled out
- Classroom at `/learn`, no table needed: graded drills (pot odds, bluff
  break-even & MDF, out-counting with real cards, equity estimation against a
  live Monte-Carlo), step-through walkthroughs of four famous hands
  (Moneymaker's bluff, Chan vs. Seidel '88, Hansen vs. Negreanu quads,
  Ferguson vs. Cloutier 2000) with equities computed live, and a cheat sheet
- Host-only "Review" drawer after every hand: each action with the pot odds it
  faced, every bot's written reasoning, showdown reveals, and Monte-Carlo
  equity per street
- Card animations: deal-out from the table center, 3D flips for board cards
  and showdown reveals
- Manual chip add for any player (queued until the current hand ends)
- CSPRNG shuffle (`crypto.randomInt`), server-side only; clients never see
  undealt cards or other players' holes
- 45s action timer (auto check/fold), reconnect with your seat and stack intact
- Mobile layout, keyboard shortcuts: F fold, C check/call, R raise

## Test

```sh
npm test
```

`test/eval.test.js` covers the hand evaluator (categories, kickers, wheel,
split-pot ties). `test/tourney.test.js` runs a bots-only tournament to a
winner (levels, antes, chip conservation, places) and checks a shove-every-hand
player loses to the bots. `test/game.test.js` boots the server in fast mode, plays 25+
hands with two scripted humans and four bots, and asserts chip conservation on
every state broadcast plus side-pot payout integrity.

## Deploying

The client + classroom are live at https://holdem-noir.vercel.app (static
deploy; `.vercelignore` keeps the server out, `vercel deploy --prod` to update).
The classroom is fully functional there.

The game server keeps live WebSocket state in memory, so it needs a
long-running Node host, which Vercel can't run. For live tables from the Vercel
page: run `npm start` on any machine (tunnel with `ngrok http 3000` to play
across networks) and put that address in the lobby's "game server address"
field. Or host the server on Fly.io/Railway/Render and point the field there
once.
