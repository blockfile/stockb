'use strict';

process.env.DRY_RUN = 'true';

const test = require('node:test');
const assert = require('node:assert');
const { chunk } = require('./airdrop');

test('chunk splits allocations into batches of the requested size', () => {
  assert.deepStrictEqual(chunk([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
});

test('chunk returns one batch when the size exceeds the input', () => {
  assert.deepStrictEqual(chunk([1, 2], 10), [[1, 2]]);
});

test('chunk never produces a zero-size batch, which would loop forever', () => {
  assert.deepStrictEqual(chunk([1, 2], 0), [[1], [2]]);
  assert.deepStrictEqual(chunk([1, 2], -5), [[1], [2]]);
});

test('chunk of an empty list is an empty list', () => {
  assert.deepStrictEqual(chunk([], 5), []);
});

test('chunk preserves order and loses no recipients', () => {
  const input = Array.from({ length: 97 }, (_, i) => i);
  const batches = chunk(input, 30);
  assert.strictEqual(batches.length, 4);
  assert.deepStrictEqual(batches.flat(), input, 'every recipient survives batching, in order');
});

// ── ledgerRow: what each payout records ─────────────────────────────────────
const { ledgerRow } = require('./airdrop');
const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const TSLA = '0x322f0929c4625ed5bad873c95208d54e1c003b2d';
const E18 = 10n ** 18n;

test('an NVDA payout stands for exactly its own amount of NVDA', () => {
  const r = ledgerRow({ owner: '0xh', amountRaw: String(2n * E18) }, { rewardToken: NVDA, symbol: 'NVDA', decimals: 18, quoteToken: NVDA, quoteDecimals: 18 });
  assert.strictEqual(r.symbol, 'NVDA');
  assert.strictEqual(r.amountUi, 2);
  assert.strictEqual(r.quoteRaw, String(2n * E18));
  assert.strictEqual(r.quoteUi, 2);
});

test('a stock payout records the stock amount AND the NVDA that bought it', () => {
  const r = ledgerRow(
    { owner: '0xh', amountRaw: String(E18 / 100n), quoteRaw: String(3n * E18) },
    { rewardToken: TSLA, symbol: 'TSLA', decimals: 18, quoteToken: NVDA, quoteDecimals: 18 }
  );
  assert.strictEqual(r.rewardToken, TSLA);
  assert.strictEqual(r.symbol, 'TSLA');
  assert.strictEqual(r.amountUi, 0.01);
  assert.strictEqual(r.quoteUi, 3);
});

test('a non-NVDA payout with no recorded NVDA value says so, rather than guessing', () => {
  const r = ledgerRow({ owner: '0xh', amountRaw: '5' }, { rewardToken: TSLA, symbol: 'TSLA', decimals: 18, quoteToken: NVDA, quoteDecimals: 18 });
  assert.strictEqual(r.quoteRaw, null);
  assert.strictEqual(r.quoteUi, null);
});
