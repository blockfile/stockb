'use strict';

process.env.DRY_RUN = 'true';

const test = require('node:test');
const assert = require('node:assert');
const { buyStock, minOutFor } = require('./stockswap');

const TSLA = { symbol: 'TSLA', address: '0x322f0929c4625ed5bad873c95208d54e1c003b2d', decimals: 18 };

test('the floor sits the slippage allowance under a fresh quote', () => {
  assert.strictEqual(minOutFor(10_000n, 100), 9_900n, '1% under');
  assert.strictEqual(minOutFor(10_000n, 0), 10_000n);
});

test('a dry run buys nothing and returns the quoted amount as if bought', async () => {
  const r = await buyStock({ stock: TSLA, route: { path: '0xabc', out: 777n }, amountInRaw: 10n ** 18n });
  assert.strictEqual(r.bought, true);
  assert.strictEqual(r.boughtRaw, 777n);
  assert.match(r.signature, /^stockswap_/, 'a fabricated signature, never a real-looking hash');
});

test('nothing to spend is a skip, not a swap', async () => {
  const r = await buyStock({ stock: TSLA, route: { path: '0xabc', out: 777n }, amountInRaw: 0n });
  assert.strictEqual(r.bought, false);
  assert.strictEqual(r.skipped, true);
});
