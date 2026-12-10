# Stock-matched rewards

Each eligible holder is paid in the **tokenized stock they already hold**. The
amount is sized by how much STOCKB they hold. Holders with no approved stock are
paid NVDA, the asset creator fees arrive in.

`STOCK_REWARDS=false` turns this off, and everyone is paid NVDA as before.

## The cycle

```
claim NVDA fees (unchanged)
  ├─ 10% gas    (unchanged)
  ├─ 80% reward:
  │     1. snapshot eligible STOCKB holders      MIN_HOLD, exclude set (unchanged)
  │     2. size each holder's share in NVDA      pro-rata on STOCKB, cap, clusters
  │     3. read every holder's balance of every approved stock   (Multicall3)
  │     4. price the stocks anyone holds                         (DexScreener)
  │     5. pick each holder's top stock by USD value, group holders by it
  │     6. find each group's best route and check it against fair price
  │        (no fair route → that stock is excluded and step 5 runs again)
  │     7. per stock group: one swap NVDA → stock, then one disperse
  │     8. everyone left over: paid NVDA directly, no swap
  └─ 10% buyback → 0x…dEaD (unchanged)
```

Steps 3–6 only read the chain (`eth_call`). Nothing is sent until the plan is
final.

## Rules

1. **How much: by STOCKB holding only.** Each share is computed exactly as
   before the feature, in NVDA. The stock decides *what* a holder is paid in,
   never *how much*.
2. **Which stock: the highest USD value they hold.** Ranked by
   `balance × price`, not by share count. Ties go to the lower address, so the
   same inputs always give the same pick.
3. **Approved list: every equity pons offers as a launch pair.** There are 80,
   in [src/stocks/list.js](../src/stocks/list.js), copied from pons's app on
   2026-12-10. `STOCKS=TSLA,AAPL,…` narrows the list, and an unknown symbol
   fails startup. Before the first buy of each stock, its bytecode is checked
   against the beacon proxy that every genuine Robinhood stock shares
   (`checkQuoteToken`). At least five impostor NVDA tokens exist on this chain.
4. **Minimum holding: `MIN_STOCK_USD` (default $5).** A smaller holding does
   not count, so $0.01 of a stock cannot decide what someone is paid in.
5. **Default: NVDA.** This covers a holder with no qualifying stock, or whose top
   stock is NVDA itself. They are paid without a swap.
6. **Same wallet only.** Nothing links wallets together.
7. **Unbuyable stock → next stock.** If a holder's top stock has no route, or
   its best route fills more than `MAX_STOCK_BUY_LOSS_PCT` (default 5%) below
   the dollar prices, that stock is excluded and the holder gets their **next**
   stock. They only fall back to NVDA when none of their stocks can be bought.
8. **Small groups → NVDA.** A group whose NVDA total is under
   `MIN_STOCK_BUY_QUOTE` (default 0.01 NVDA) is paid NVDA instead of swapped.
9. **A failed buy loses nothing.** The NVDA was not spent, so that group is paid
   NVDA in the same cycle.

## Example

The reward share of one cycle is 100 NVDA. Three eligible holders:

| Holder | STOCKB held | Share   | Stocks held (USD value) | Paid in |
|--------|------------:|--------:|-------------------------|---------|
| A      | 5,000,000   | 50 NVDA | TSLA $900, NVDA $200    | TSLA    |
| B      | 3,000,000   | 30 NVDA | none                    | NVDA    |
| C      | 2,000,000   | 20 NVDA | ORCL $500, AAPL $400    | AAPL    |

- C's top stock is ORCL, but ORCL has no Uniswap v3 route from NVDA, so C is
  paid in AAPL, their next stock.
- TSLA group: 50 NVDA is swapped for TSLA, and A receives all of it.
- AAPL group: 20 NVDA is swapped for AAPL, and C receives all of it.
- B is sent 30 NVDA directly.

When a group has several holders, its swap output is split between them in
proportion to their NVDA shares, by largest remainder so it re-adds exactly.

## Routes

Pons buys pair stocks through Uniswap v3 SwapRouter02
(`0xCaf681a6…`, the router the gas leg already uses). But pons asks its own
server for the path, and on 2026-12-10 that server quoted COST, MRNA and SGOV at
a millionth of their price.

So the bot finds its own route. It quotes every candidate path with QuoterV2
(`0x33e885eD…`, the quoter pons's app uses), as `eth_call`, and the most output
wins. The candidates are:

- NVDA → stock directly;
- through WETH;
- through USDG.

Each is tried at every fee tier. Across pons's 80 stocks this matched or beat
pons's route every time. Right before sending, the route is quoted again, and
the floor is set `STOCK_SLIPPAGE_BPS` (default 100 = 1%) under that fresh quote.

Measured on 2026-12-10:

- **68 of the 80** stocks had a route from NVDA. These 12 had none: BULL, SNOW,
  EWY, CEG, RKLB, ORCL, NBIS, DDOG, PENG, P, JPM and GDX.
- **Price:** DexScreener priced 77 of the 80. V, JPM and CEG had no price, so
  they cannot be picked.
- **Fill:** checked routes filled within 0.6% of the dollar-price fair amount.
  Most go through USDG.
- **Read cost:** balance reads cost about 1 ms per holder × stock. 300 holders ×
  80 stocks is about 25 s per cycle (`STOCK_BALANCE_BATCH`, default 1000 calls
  per `eth_call`).
- **Swap check:** an `eth_call` of the bot's own `exactInput` calldata, from a
  real NVDA holder, returned 0.1807 TSLA for 0.5 NVDA, matching the quote.

## Records and the API

- **Ledger rows:** every payout row stores the stock paid (`reward_token`,
  `symbol`, `amount_*`) **and the NVDA it stood for** (`quote_raw`,
  `quote_ui`).
- **`totalRewarded`** in `/stats` is the sum in NVDA across every stock paid,
  and `totalRewardedUsd` multiplies it by the NVDA price. Summing the payout
  amounts directly would add 0.01 TSLA to 3 NVDA as if they were the same thing.
- **`/rewards`:** each row and transaction carries `symbol`, `token` and
  `nvdaValue`, so a site can label each payout with its own ticker.
- **Cycle steps:** a cycle records `stock-plan` (the groups, small groups,
  unbuyable stocks and reasons). Then, for each group, it records `stock-swap`
  and `airdrop`. The NVDA group follows with `reward-swap` (a no-op for NVDA)
  and `airdrop`.

## Where the code is

| Piece | File |
|-------|------|
| Approved list (pons's 80 equities) | `src/stocks/list.js` |
| Pick a stock, group holders, small groups | `src/services/stockpick.js` |
| Plan: balances, prices, routes, fairness, re-pick | `src/services/stockplan.js` |
| Stock prices (DexScreener, 30 per request) | `src/services/stockprices.js` |
| Balances (Multicall3) | `src/evm/stockbalances.js` |
| Routes and the fair-price check | `src/evm/stockroute.js` |
| The buy (SwapRouter02 `exactInput`) | `src/evm/stockswap.js` |
| Dry-run stand-ins (no network) | `src/evm/simstocks.js` |
| The leg inside a cycle | `src/jobs/stockleg.js`, `runRewardLeg` in `src/jobs/cycle.js` |

## Not verified yet

- **No live payout in a stock has been sent.** Every chain step was checked by
  reads and `eth_call` only. The first real cycle should run with small
  amounts.
- **Each stock's acceptance of the disperser is unproven.** The disperser pulls
  each stock with `transferFrom` after a one-time approval. Stocks trade freely
  through the pools, but the issuer can upgrade every stock at once (beacon
  proxy). A failed disperse batch is recorded as failed, and that stock stays in
  the wallet, the same as a failed NVDA batch.
