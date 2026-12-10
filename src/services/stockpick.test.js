'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { pickStock, planGroups } = require('./stockpick');

const E18 = 10n ** 18n;
const NVDA = { symbol: 'NVDA', address: '0x000000000000000000000000000000000000000a', decimals: 18 };
const TSLA = { symbol: 'TSLA', address: '0x000000000000000000000000000000000000000b', decimals: 18 };
const GME = { symbol: 'GME', address: '0x000000000000000000000000000000000000000c', decimals: 18 };
const AAPL = { symbol: 'AAPL', address: '0x000000000000000000000000000000000000000d', decimals: 18 };
const STOCKS = [NVDA, TSLA, GME, AAPL];
const PRICES = new Map([
  [NVDA.address, 180],
  [TSLA.address, 400],
  [GME.address, 5],
  [AAPL.address, 200],
]);

const held = (entries) => new Map(entries.map(([s, units]) => [s.address, BigInt(Math.round(units * 1e6)) * 10n ** 12n]));

test('pays in the stock worth the most in dollars, not the most shares', () => {
  // 30 GME is $150; 1 TSLA is $400. Share count would pick GME.
  const pick = pickStock(held([[GME, 30], [TSLA, 1]]), STOCKS, PRICES, { minStockUsd: 1 });
  assert.strictEqual(pick.symbol, 'TSLA');
  assert.strictEqual(pick.usd, 400);
});

test('a holding below MIN_STOCK_USD does not count', () => {
  // $0.50 of TSLA must not decide what a holder is paid in.
  assert.strictEqual(pickStock(held([[TSLA, 0.00125]]), STOCKS, PRICES, { minStockUsd: 1 }), null);
});

test('a stock with no price cannot win', () => {
  const prices = new Map(PRICES);
  prices.delete(TSLA.address);
  const pick = pickStock(held([[TSLA, 5], [GME, 1]]), STOCKS, prices, { minStockUsd: 1 });
  assert.strictEqual(pick.symbol, 'GME');
});

test('an excluded stock is skipped, and the holder gets their next one', () => {
  const pick = pickStock(held([[TSLA, 1], [AAPL, 1]]), STOCKS, PRICES, {
    minStockUsd: 1,
    excluded: new Set([TSLA.address]),
  });
  assert.strictEqual(pick.symbol, 'AAPL');
});

test('a holder with no approved stock gets no pick', () => {
  assert.strictEqual(pickStock(new Map(), STOCKS, PRICES, { minStockUsd: 1 }), null);
  assert.strictEqual(pickStock(undefined, STOCKS, PRICES, { minStockUsd: 1 }), null);
});

test('an exact tie is broken the same way every time', () => {
  // 2 AAPL and 1 TSLA are both $400.
  const a = pickStock(held([[AAPL, 2], [TSLA, 1]]), STOCKS, PRICES, { minStockUsd: 1 });
  const b = pickStock(held([[TSLA, 1], [AAPL, 2]]), STOCKS, PRICES, { minStockUsd: 1 });
  assert.strictEqual(a.symbol, b.symbol);
});

// ── planGroups ─────────────────────────────────────────────────────────────

const allocations = [
  { owner: '0xA', amountRaw: String(5n * E18) }, // holds TSLA
  { owner: '0xB', amountRaw: String(3n * E18) }, // holds nothing
  { owner: '0xC', amountRaw: String(2n * E18) }, // holds TSLA
  { owner: '0xD', amountRaw: String(1n * E18) }, // holds NVDA most
];
const holdings = new Map([
  ['0xa', held([[TSLA, 2]])],
  ['0xc', held([[TSLA, 1], [GME, 3]])],
  ['0xd', held([[NVDA, 10], [GME, 1]])],
]);
const base = { allocations, holdings, stocks: STOCKS, prices: PRICES, quoteToken: NVDA.address, minStockUsd: 1, minBuyRaw: 0n };

test('holders are grouped by the stock they are paid in, with the group NVDA total', () => {
  const plan = planGroups(base);
  assert.strictEqual(plan.groups.length, 1);
  const tsla = plan.groups[0];
  assert.strictEqual(tsla.stock.symbol, 'TSLA');
  assert.deepStrictEqual(tsla.members.map((m) => m.owner), ['0xA', '0xC']);
  assert.strictEqual(tsla.quoteRaw, 7n * E18, '5 + 2 NVDA');
});

test('no stock, or NVDA as the top stock, means paid in NVDA with no swap', () => {
  const plan = planGroups(base);
  assert.deepStrictEqual(plan.defaultMembers.map((m) => m.owner).sort(), ['0xB', '0xD']);
});

test('every allocation lands in exactly one place, so nothing is paid twice or dropped', () => {
  const plan = planGroups(base);
  const placed = [...plan.defaultMembers, ...plan.groups.flatMap((g) => g.members)];
  const sum = placed.reduce((s, m) => s + BigInt(m.amountRaw), 0n);
  assert.strictEqual(placed.length, allocations.length);
  assert.strictEqual(sum, 11n * E18);
});

test('a group too small to be worth a swap is paid in NVDA instead', () => {
  const plan = planGroups({ ...base, minBuyRaw: 8n * E18 });
  assert.strictEqual(plan.groups.length, 0);
  assert.strictEqual(plan.defaultMembers.length, 4);
  assert.deepStrictEqual(plan.smallGroups, ['TSLA']);
});

test('the pick for every holder is reported, for the cycle record', () => {
  const plan = planGroups(base);
  assert.strictEqual(plan.picks.get('0xa').symbol, 'TSLA');
  assert.strictEqual(plan.picks.get('0xb'), null);
  assert.strictEqual(plan.picks.get('0xd').symbol, 'NVDA');
});
