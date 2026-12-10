'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { planStockRewards } = require('./stockplan');

const E18 = 10n ** 18n;
const NVDA = { symbol: 'NVDA', address: '0x000000000000000000000000000000000000000a', decimals: 18 };
const TSLA = { symbol: 'TSLA', address: '0x000000000000000000000000000000000000000b', decimals: 18 };
const ORCL = { symbol: 'ORCL', address: '0x000000000000000000000000000000000000000c', decimals: 18 };
const AAPL = { symbol: 'AAPL', address: '0x000000000000000000000000000000000000000d', decimals: 18 };
const STOCKS = [NVDA, TSLA, ORCL, AAPL];
const PRICES = new Map([[NVDA.address, 100], [TSLA.address, 400], [ORCL.address, 200], [AAPL.address, 200]]);

const allocations = [
  { owner: '0xA', amountRaw: String(4n * E18) },
  { owner: '0xB', amountRaw: String(1n * E18) },
];

function deps({ balances, prices = PRICES, routes = {} } = {}) {
  const calls = { prices: 0, routes: [] };
  return {
    calls,
    readBalances: async () => balances,
    getPrices: async (addrs) => {
      calls.prices += 1;
      return { prices: new Map([...prices].filter(([a]) => addrs.includes(a))), failed: [] };
    },
    // Default: every stock buys at exactly the fair price.
    findRoute: async ({ stock, amountIn }) => {
      calls.routes.push(stock);
      if (stock in routes) return routes[stock] && routes[stock](amountIn);
      const fair = (amountIn * BigInt(PRICES.get(NVDA.address))) / BigInt(PRICES.get(stock));
      return { tokens: [NVDA.address, stock], fees: [500], path: `0xpath${stock}`, out: fair };
    },
  };
}

const base = { allocations, stocks: STOCKS, quoteToken: NVDA.address, quoteDecimals: 18, minStockUsd: 1, minBuyRaw: 0n, maxLossPct: 5 };
const bal = (entries) => new Map(entries.map(([owner, list]) => [owner, new Map(list.map(([s, n]) => [s.address, BigInt(n) * E18]))]));

test('each group comes back with the route it will be bought through', async () => {
  const d = deps({ balances: bal([['0xa', [[TSLA, 1]]]]) });
  const plan = await planStockRewards({ ...base, ...d });
  assert.strictEqual(plan.groups.length, 1);
  assert.strictEqual(plan.groups[0].stock.symbol, 'TSLA');
  assert.strictEqual(plan.groups[0].route.path, `0xpath${TSLA.address}`);
  assert.deepStrictEqual(plan.defaultMembers.map((m) => m.owner), ['0xB']);
});

test('a top stock with no route moves the holder to their next stock, not to NVDA', async () => {
  // 0xA holds $400 of ORCL and $200 of AAPL; ORCL has no v3 route from NVDA.
  const d = deps({ balances: bal([['0xa', [[ORCL, 2], [AAPL, 1]]]]), routes: { [ORCL.address]: null } });
  const plan = await planStockRewards({ ...base, ...d });
  assert.strictEqual(plan.groups.length, 1);
  assert.strictEqual(plan.groups[0].stock.symbol, 'AAPL');
  assert.deepStrictEqual(plan.unbuyable, [{ symbol: 'ORCL', reason: 'no route from NVDA' }]);
});

test('a route that fills far below fair price is refused like a missing one', async () => {
  // A thin pool returning a tenth of the fair amount.
  const thin = (amountIn) => ({ tokens: [], fees: [], path: '0xthin', out: amountIn / 40n });
  const d = deps({ balances: bal([['0xa', [[TSLA, 1]]]]), routes: { [TSLA.address]: thin } });
  const plan = await planStockRewards({ ...base, ...d });
  assert.strictEqual(plan.groups.length, 0);
  assert.deepStrictEqual(plan.defaultMembers.map((m) => m.owner).sort(), ['0xA', '0xB']);
  assert.strictEqual(plan.unbuyable[0].symbol, 'TSLA');
  assert.match(plan.unbuyable[0].reason, /below fair price/);
});

test('no NVDA price means no fairness check, so everyone is paid NVDA', async () => {
  const prices = new Map(PRICES);
  prices.delete(NVDA.address);
  const d = deps({ balances: bal([['0xa', [[TSLA, 1]]]]), prices });
  const plan = await planStockRewards({ ...base, ...d });
  assert.strictEqual(plan.groups.length, 0);
  assert.strictEqual(plan.defaultMembers.length, 2);
  assert.match(plan.reason, /NVDA price/);
});

test('when nobody holds a stock, no price is fetched and no route is quoted', async () => {
  const d = deps({ balances: new Map() });
  const plan = await planStockRewards({ ...base, ...d });
  assert.strictEqual(plan.groups.length, 0);
  assert.strictEqual(d.calls.prices, 0);
  assert.strictEqual(d.calls.routes.length, 0);
});

test('a stock is quoted once per group size, not once per pass', async () => {
  // Two passes happen (ORCL is excluded in the first); TSLA's group does not
  // change between them, so its route is not quoted twice.
  const d = deps({
    balances: bal([['0xa', [[TSLA, 1]]], ['0xb', [[ORCL, 5], [AAPL, 1]]]]),
    routes: { [ORCL.address]: null },
  });
  await planStockRewards({ ...base, ...d });
  assert.strictEqual(d.calls.routes.filter((s) => s === TSLA.address).length, 1);
});
