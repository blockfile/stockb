'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { priceMap, fetchStockPrices } = require('./stockprices');

const TSLA = '0x322f0929c4625ed5bad873c95208d54e1c003b2d';
const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';

const pair = (base, priceUsd, liq, chainId = 'robinhood') => ({
  chainId,
  baseToken: { address: base.toUpperCase().replace('0X', '0x') },
  priceUsd: String(priceUsd),
  liquidity: { usd: liq },
});

test('each stock is priced from its deepest pair', () => {
  const m = priceMap([pair(TSLA, 350, 10_000), pair(TSLA, 357, 260_000), pair(NVDA, 128, 1_300_000)], {
    chainId: 'robinhood',
    minLiquidityUsd: 500,
  });
  assert.strictEqual(m.get(TSLA), 357);
  assert.strictEqual(m.get(NVDA), 128);
});

test('a dust pool never prices a stock', () => {
  // A $3 pool quotes a price as readily as a real market does.
  const m = priceMap([pair(TSLA, 9999, 3)], { chainId: 'robinhood', minLiquidityUsd: 500 });
  assert.strictEqual(m.has(TSLA), false);
});

test('pairs on another chain are ignored', () => {
  const m = priceMap([pair(TSLA, 357, 260_000, 'base')], { chainId: 'robinhood', minLiquidityUsd: 500 });
  assert.strictEqual(m.has(TSLA), false);
});

test('a missing or nonsense price is no price', () => {
  const m = priceMap([{ ...pair(TSLA, 0, 260_000), priceUsd: 'abc' }], { chainId: 'robinhood', minLiquidityUsd: 500 });
  assert.strictEqual(m.has(TSLA), false);
});

test('addresses are requested 30 at a time', async () => {
  const urls = [];
  const addrs = Array.from({ length: 65 }, (_, i) => `0x${i.toString(16).padStart(40, '0')}`);
  await fetchStockPrices(addrs, {
    fetchFn: async (url) => {
      urls.push(url);
      return [];
    },
  });
  assert.strictEqual(urls.length, 3);
  assert.strictEqual(urls[0].split('/').pop().split(',').length, 30);
  assert.strictEqual(urls[2].split('/').pop().split(',').length, 5);
});

test('one failed batch leaves those stocks unpriced instead of failing them all', async () => {
  const addrs = Array.from({ length: 31 }, (_, i) => `0x${i.toString(16).padStart(40, '0')}`);
  let call = 0;
  const out = await fetchStockPrices(addrs, {
    fetchFn: async () => {
      call += 1;
      if (call === 1) throw new Error('HTTP 503');
      return [pair(addrs[30], 12, 50_000)];
    },
  });
  assert.strictEqual(out.prices.get(addrs[30]), 12);
  assert.strictEqual(out.failed.length, 30);
});
