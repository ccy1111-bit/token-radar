# Token Radar

[![make.fun · token-radar-01](https://make.fun/badge/token-radar-01.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![rank](https://make.fun/badge/token-radar-01/ccy1111-bit/token-radar/rank.svg)](https://make.fun/bounty/token-radar-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)
[![reward](https://make.fun/badge/token-radar-01/ccy1111-bit/token-radar/reward.svg)](https://make.fun/bounty/token-radar-01?utm_source=github&utm_medium=readme&utm_campaign=token-radar-01)

Built for the [make.fun token-radar-01 bounty](https://make.fun/bounty/token-radar-01): rank pre-token protocols by what their launch would be worth.

A ranked board of pre-token protocols, built from one frozen snapshot of the
protocol universe. The board answers one question: if a protocol with no token
yet launched one today, how big would it be?

## What it is

- `main.ts` — the entrypoint. It reads the snapshot, builds the board, writes
  `board.json`, `data.js`, the dashboard and the screenshots into an output
  directory, and finishes by writing `dossier.json`.
- `lib/model.ts` — the model. It scores every protocol from the snapshot's own
  figures only: TVL, seven-day growth, age with no token, chain spread, and
  where the protocol's TVL sits inside its own category.
- `dashboard/` — a plain page with no framework and no network. It renders the
  ranked board, lets the reader search, filter by category, sort, and open a
  detail drawer with the model's own numbers and the protocol's farm plan.
- `vendor/makefun-board.ts` — the kit's board builder, used to write the
  dossier. It is the kit's file, not this entry's code.

## The model

Implied value is one function of the snapshot figures:

```
implied = round(
  tvl_usd x 0.25
  x (1 + clamp(change_7d, -60, 120) / 100 x 0.5)
  x (0.6 + min(age_days, 1095) / 1095 x 0.4)
  x (0.95 + 0.05 x min(chains, 3))
  x (0.9 + 0.2 x category_percentile)
)
```

Age is the time since the protocol was first listed, the best record of how
long it has run with no token; an unlisted age uses 365 days. Chain spread
counts how many chains a protocol runs on. Category position counts where its
TVL sits inside its own category, so a leader in a small category can outrank
a follower in a big one. No protocol name is ever special-cased: the same
function scores every row.

## Who gets ranked

A protocol is pre-token when its snapshot entry records no market cap, no
CoinGecko id and no symbol. The board covers every slug in the snapshot's
watchlist — the floor, never a ceiling — and adds every other rankable
pre-token protocol below that floor, by TVL. Protocols whose token already
trades are set aside with their market caps shown, never ranked.

## Farm plans

Each row carries six steps: open a fresh wallet on the protocol's main chain,
take the position its category calls for, repeat a small weekly action, hold
for at least 30 to 60 days, check the points page from the link the protocol
itself publishes, and log everything before unwinding. The capital, the hold
and the gas all follow the protocol's own TVL, chains and age, so two
protocols in different categories never share a plan word for word.

## Run it

```
node main.ts --input <snapshot.json>
```

`MAKEFUN_OUTPUT_DIR` sets the output directory, default `/output`. The run
needs Node.js 22.18 or later. Screenshots are taken from the built dashboard
with a local browser; the three views are the board, one protocol's detail,
and one category's filter.
