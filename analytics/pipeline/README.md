# Starknet Gaming: Analytics pipeline

`/analytics` on [starknet-gaming.com](https://starknet-gaming.com/analytics/) shows weekly and
monthly activity for every game in the site's registry. The numbers are read **straight from the
games' smart contracts** and refresh by themselves. Nobody runs a script and nothing is typed in by hand.

## How it works

```text
index.html (GAMES)  ─┐
game-sources.json   ─┼─>  onchain.mjs  ─>  analytics/data/onchain.json  ─>  analytics/index.html
OLI labels          ─┤      (GitHub Action, Mondays + 1st of month)
Starknet RPC        ─┤
Herald (Realms)     ─┘
```

1. **Games.** `onchain.mjs` reads the `GAMES` array from the main `index.html`, so a game added
   to the site is picked up on the next run.
2. **Contracts.** `game-sources.json` maps each game to its contracts:
   - `growthepie`: the project's key in the [Open Labels Initiative](https://www.openlabelsinitiative.org/).
     Its labelled *gaming* contracts that were active in the last 180 days are read. When a game
     ships a new contract version and labels it, the pipeline follows without a code change.
   - `contracts`: extra addresses to read (for games that are not labelled yet).
   - `include` / `exclude`: regexes on contract labels.
   - `herald_mode`: the game lives on the Realms shard and is read from Herald.
   - `note`: shown on the dashboard when a game has no public contracts.
3. **Chain.** Over Starknet JSON-RPC, one pass of `starknet_getEvents` covers every contract of
   every game. That collects every transaction that touched a game. `starknet_getTransactionByHash`
   (batched) gives each transaction's sender account.
4. **Counting.**
   - A transaction counts once per game, however many events it fires.
   - A wallet is the account that sent the transaction.
   - Days are UTC, weeks run Monday to Monday, months are calendar months.
5. **Realms: Frontier** runs on its own shard. Its seasons, players, realms and daily transactions
   come from [Herald](https://docs.realms.party/data/get-the-data/) (`/games`, `/games/:id/stats`),
   and the dashboard also refreshes them live in the browser.
6. **Output.** `analytics/data/onchain.json` holds, per game:
   - `weekly` and `monthly`: transactions and wallets per period, with a `final` flag.
   - `daily`: the last 62 days.
   - `contracts`: the contracts read, with their event counts.
   - `compare`: growthepie's 30-day numbers for the same project, as a cross-check.

## Schedule

`.github/workflows/analytics-onchain.yml` runs:

- **every Monday at 04:17 UTC**, which closes the week that just ended;
- **on the 1st of each month at 04:47 UTC**, which closes the month.

Closed periods are frozen and kept, so history keeps growing (up to 104 weeks and 36 months). The
open week and month are recounted on every run. The job commits `onchain.json` to `main`, and Vercel
redeploys the site.

**Run it by hand:** open GitHub → Actions → *Analytics onchain update* → *Run workflow*. Tick
*Recount every week and month from scratch* only after changing a game's contracts.

## RPC

By default the job uses the public `https://starknet-rpc.publicnode.com` endpoint. For more
headroom, add a repository secret `STARKNET_RPC_URL` with your own mainnet RPC URL. Alchemy,
Infura, Blast or Chainstack all work, and you can give several URLs separated by commas as
fallbacks. The endpoint must accept JSON-RPC batch requests.

## Run locally

```bash
node analytics/pipeline/onchain.mjs                       # normal update
node analytics/pipeline/onchain.mjs --weeks 12 --months 6 # history depth (defaults)
node analytics/pipeline/onchain.mjs --only loot-survivor  # one game
node analytics/pipeline/onchain.mjs --full                # recount everything
```

Node 20 or newer, no dependencies. Behind an HTTP proxy, run it with `NODE_USE_ENV_PROXY=1`
(Node ≥ 22.21).

## Adding a game's contracts

Add the addresses to the game's entry in `game-sources.json`:

```json
"stakewars": {
  "contracts": [
    { "address": "0x0123…", "label": "StakeWars Game" }
  ]
}
```

The dashboard shows the game from the next run on. If the project is labelled in OLI, set
`"growthepie": "<owner_project>"` instead and its contracts are found automatically.

## Read with care

- Wallet totals on the overview add up each game's unique wallets. A player active in two games
  counts twice there.
- A wallet is not a person. Games that sponsor transactions through a relayer can show fewer
  wallets than players, and session keys or multi-wallet play can show more.
- Only contracts listed for a game are counted.

## Legacy files

These are the previous Starkscan → Supabase pipeline. The new dashboard does not read them, and they
are kept for reference only:

- `schema.sql`, `migration-002-multicontract.sql` and `registry-seed-final.sql`;
- `pull-lib.mjs`, `weekly-pull.mjs`, `backfill.mjs` and `discover.mjs`;
- `sg-track.js` and `manual-tracking-notes.md`.

Its workflows (`analytics-daily-pull.yml` and `analytics-backfill.yml`) now only run when started by hand.
