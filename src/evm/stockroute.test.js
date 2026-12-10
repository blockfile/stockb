'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { encodePath, candidatePaths, findBestRoute, fairOut, isFairFill } = require('./stockroute');

const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const WETH = '0x0bd7d308f8e1639fab988df18a8011f41eacad73';
const USDG = '0x5fc5360d0400a0fd4f2af552add042d716f1d168';
const TSLA = '0x322f0929c4625ed5bad873c95208d54e1c003b2d';
const E18 = 10n ** 18n;

test('a path encodes exactly as Uniswap v3 expects it', () => {
  // The route pons's own router API returned for NVDA -> TSLA on 2026-12-10.
  const want = '0xd0601CE157Db5bdC3162BbaC2a2C8aF5320D9EEC0001f40Bd7D308f8E1639FAb988df18A8011f41EAcAD73000bb8322F0929c4625eD5bAd873c95208D54E1c003b2d';
  assert.strictEqual(encodePath([NVDA, WETH, TSLA], [500, 3000]), want.toLowerCase());
});

test('candidates cover direct, via WETH and via USDG, at every fee tier', () => {
  const c = candidatePaths({ quote: NVDA, stock: TSLA, hubs: [WETH, USDG] });
  assert.strictEqual(c.filter((p) => p.tokens.length === 2).length, 4, 'direct at 4 fee tiers');
  assert.strictEqual(c.filter((p) => p.tokens[1] === WETH).length, 8, 'NVDA-WETH at 2 tiers x WETH-TSLA at 4');
  assert.strictEqual(c.filter((p) => p.tokens[1] === USDG).length, 8);
  for (const p of c) {
    assert.strictEqual(p.tokens[0], NVDA);
    assert.strictEqual(p.tokens[p.tokens.length - 1], TSLA);
    assert.strictEqual(p.fees.length, p.tokens.length - 1);
  }
});

test('the route that returns the most stock wins', async () => {
  const quotes = { [encodePath([NVDA, USDG, TSLA], [500, 500])]: 362n, [encodePath([NVDA, WETH, TSLA], [500, 3000])]: 360n };
  const route = await findBestRoute({
    quote: NVDA,
    stock: TSLA,
    amountIn: E18,
    hubs: [WETH, USDG],
    quoteFn: async (path) => quotes[path] || 0n,
  });
  assert.deepStrictEqual(route.tokens, [NVDA, USDG, TSLA]);
  assert.strictEqual(route.out, 362n);
  assert.strictEqual(route.path, encodePath([NVDA, USDG, TSLA], [500, 500]));
});

test('a candidate whose pool does not exist is skipped, not fatal', async () => {
  const good = encodePath([NVDA, TSLA], [3000]);
  const route = await findBestRoute({
    quote: NVDA,
    stock: TSLA,
    amountIn: E18,
    hubs: [WETH, USDG],
    quoteFn: async (path) => {
      if (path === good) return 5n;
      throw new Error('execution reverted');
    },
  });
  assert.strictEqual(route.out, 5n);
});

test('no route at all is null', async () => {
  const route = await findBestRoute({ quote: NVDA, stock: TSLA, amountIn: E18, hubs: [WETH, USDG], quoteFn: async () => 0n });
  assert.strictEqual(route, null);
});

test('fair output is what the dollar prices say the NVDA should buy', () => {
  // 2 NVDA at $128 is $256, which is 0.64 of a $400 stock.
  const fair = fairOut({ amountIn: 2n * E18, quoteDecimals: 18, stockDecimals: 18, quoteUsd: 128, stockUsd: 400 });
  assert.strictEqual(fair, 640000000000000000n);
});

test('a fill far below fair price is refused; one within the allowance is not', () => {
  // A thin pool can quote 1/10th of the real price. Buying through it would pay
  // holders a tenth of what they were owed.
  const fair = 1000n;
  assert.strictEqual(isFairFill(960n, fair, 5), true, '4% under fair is within 5%');
  assert.strictEqual(isFairFill(940n, fair, 5), false, '6% under fair is not');
  assert.strictEqual(isFairFill(100n, fair, 5), false);
  assert.strictEqual(isFairFill(1100n, fair, 5), true, 'better than fair is fine');
});

test('with a price missing, fair output is unknown (0), not a crash', () => {
  // DexScreener has no price for some listed stocks (V, JPM and CEG on 2026-12-10).
  assert.strictEqual(fairOut({ amountIn: E18, quoteDecimals: 18, stockDecimals: 18, quoteUsd: 128, stockUsd: undefined }), 0n);
  assert.strictEqual(fairOut({ amountIn: E18, quoteDecimals: 18, stockDecimals: 18, quoteUsd: NaN, stockUsd: 400 }), 0n);
});

test('an unknown fair price never passes the fairness check', () => {
  // isFairFill(x, 0) would be true for any x, so a missing price must not
  // read as "fair".
  assert.strictEqual(isFairFill(1n, 0n, 5), false);
});
