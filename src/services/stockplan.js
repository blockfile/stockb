'use strict';

// Plan a cycle's stock payouts: who is paid in what, and through which route.
//
//   1. read every holder's balance of every approved stock
//   2. price the stocks anyone holds, plus NVDA
//   3. pick each holder's top stock and group them   (services/stockpick.js)
//   4. find a route for each group's buy, and check it fills near fair price
//   5. a stock with no fair route is excluded and step 3 runs again, so its
//      holders move to their NEXT stock rather than straight to NVDA
//
// Step 5 ends because every pass excludes at least one more stock, and there
// are only so many. Nothing here sends a transaction: routes are quoted with
// eth_call, and the buys happen in the cycle once the plan is final.

const { planGroups } = require('./stockpick');
const { fairOut, isFairFill } = require('../evm/stockroute');

/**
 * @returns {Promise<{groups: object[], defaultMembers: object[], smallGroups: string[],
 *   unbuyable: {symbol:string, reason:string}[], picks: Map, prices: Map, reason?: string}>}
 */
async function planStockRewards({
  allocations,
  stocks,
  quoteToken,
  quoteDecimals,
  minStockUsd,
  minBuyRaw,
  maxLossPct,
  readBalances,
  getPrices,
  findRoute,
}) {
  const quote = String(quoteToken).toLowerCase();
  const everyoneDefault = (reason, extra = {}) => ({
    groups: [],
    defaultMembers: [...allocations],
    smallGroups: [],
    unbuyable: [],
    picks: new Map(),
    prices: new Map(),
    reason,
    ...extra,
  });
  if (allocations.length === 0) return everyoneDefault('no eligible holders');

  const holdings = await readBalances(allocations.map((a) => a.owner), stocks.map((s) => s.address));
  const held = new Set();
  for (const m of holdings.values()) for (const a of m.keys()) held.add(a);
  if (held.size === 0) return everyoneDefault('no eligible holder holds an approved stock');

  const { prices } = await getPrices([...new Set([...held, quote])]);
  const quoteUsd = prices.get(quote);
  if (typeof quoteUsd !== 'number') {
    return everyoneDefault('NVDA price unavailable, so no buy can be checked against fair price', { prices });
  }

  const byAddress = new Map(stocks.map((s) => [s.address, s]));
  const excluded = new Set();
  const unbuyable = [];
  const quoted = new Map(); // `${stock}|${amount}` -> { route } | { reason }

  for (;;) {
    const plan = planGroups({ allocations, holdings, stocks, prices, quoteToken: quote, minStockUsd, minBuyRaw, excluded });
    let changed = false;
    for (const g of plan.groups) {
      const key = `${g.stock.address}|${g.quoteRaw}`;
      if (!quoted.has(key)) {
        const route = await findRoute({ stock: g.stock.address, amountIn: g.quoteRaw });
        if (!route) {
          quoted.set(key, { reason: 'no route from NVDA' });
        } else {
          const fair = fairOut({
            amountIn: g.quoteRaw,
            quoteDecimals,
            stockDecimals: g.stock.decimals,
            quoteUsd,
            stockUsd: prices.get(g.stock.address),
          });
          if (isFairFill(route.out, fair, maxLossPct)) {
            quoted.set(key, { route });
          } else {
            const pct = fair > 0n ? Number(((fair - route.out) * 10000n) / fair) / 100 : 100;
            quoted.set(key, { reason: `best route fills ${pct}% below fair price (limit ${maxLossPct}%)` });
          }
        }
      }
      const q = quoted.get(key);
      if (q.route) {
        g.route = q.route;
      } else {
        excluded.add(g.stock.address);
        unbuyable.push({ symbol: byAddress.get(g.stock.address).symbol, reason: q.reason });
        changed = true;
      }
    }
    if (!changed) return { ...plan, unbuyable, prices };
  }
}

module.exports = { planStockRewards };
