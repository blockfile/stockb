# stockb-api

Rewards bot and stats API for StockB on Robinhood Chain. It is a fork of a sibling
launch's bot, published without that bot's git history.

- **StockB's feature (built, not yet run live):** each holder is paid in the
  approved stock worth the most in their wallet, sized by their STOCKB balance.
  Holders with none are paid NVDA. See
  [docs/STOCK_REWARDS.md](docs/STOCK_REWARDS.md). The code is in
  `src/jobs/stockleg.js` and the `stock*` modules. The approved list is pons's 80
  pair equities (`src/stocks/list.js`).
- **Routes are found on chain, not from pons's server.** Pons's
  `/api/trade/route` returned near-zero quotes for some stocks. The bot quotes
  v3 candidate paths with QuoterV2 instead.
- **Ledger:** stock payouts store `quote_raw`/`quote_ui` (the NVDA they stood
  for). `totalRewarded` sums those, so never sum `amount_ui` across stocks.
- **Placeholders:** `STOCKB` and `StockB` stand in for the real
  ticker and name, which are not confirmed yet. The domain is stockback.finance
  (API: api.stockback.finance).
- **Unset on purpose:** `TOKEN_ADDRESS`, `WALLET_PRIVATE_KEY`,
  `DISPERSE_ADDRESS` (a disperser shared with a sibling launch would link the two
  projects on bubblemaps) and `HOLDER_INDEX_FROM_BLOCK`. `V4_BUYER_ADDRESS` and the pons
  wiring are shared with the sibling bots.
- **Comments that mention "the sibling launch"** describe incidents measured on
  the launch this bot was forked from. Comments that mention an older
  sibling describe a launch that paid holders in a third token. That code path (`buyReward`) still runs for the
  NVDA group, where it is a no-op.
- **Do not change the code in `contracts/V4Buyer.sol`.** It is the source of
  the deployed, shared V4Buyer contract. Only its comments may change.
- **npm:** the server runs npm 10. If dependencies change, regenerate the
  lockfile with `npx -y npm@10.9.8 install --package-lock-only --ignore-scripts`.
- `DRY_RUN=true` is the default. Never sign or send a transaction unless asked.
