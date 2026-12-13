'use strict';

process.env.DRY_RUN = 'true';

const test = require('node:test');
const assert = require('node:assert');
const { buildTopStocks } = require('./topstocks');

const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';
const TSLA = '0x322f0929c4625ed5bad873c95208d54e1c003b2d';
const AAPL = '0xaf3d76f1834a1d425780943c99ea8a608f8a93f9';

test('each paid stock is named from the pons list and valued at the NVDA it stood for', () => {
  const [row] = buildTopStocks([{ token: TSLA, symbol: 'TSLA', shares: 0.0724, nvdaValue: 0.2, holders: 1, sends: 1 }], { nvdaUsd: 127.55, quoteToken: NVDA });
  assert.deepStrictEqual(row, { ticker: 'TSLA', name: 'Tesla', token: TSLA, shares: 0.0724, nvdaValue: 0.2, usd: 25.51, holders: 1 });
});

test('payouts made before stock rewards (no symbol, the quote token itself) read as NVDA', () => {
  const [row] = buildTopStocks([{ token: NVDA, symbol: null, shares: 3, nvdaValue: 3, holders: 2, sends: 2 }], { nvdaUsd: 100, quoteToken: NVDA });
  assert.strictEqual(row.ticker, 'NVDA');
  assert.strictEqual(row.name, 'NVIDIA');
  assert.strictEqual(row.usd, 300);
});

test('without an NVDA price the dollar value is unknown (null), never a made-up zero', () => {
  const [row] = buildTopStocks([{ token: AAPL, symbol: 'AAPL', shares: 1, nvdaValue: 2, holders: 1, sends: 1 }], { nvdaUsd: null, quoteToken: NVDA });
  assert.strictEqual(row.usd, null);
  assert.strictEqual(row.nvdaValue, 2);
});

test('biggest first by value given, and only the top ten', () => {
  const totals = Array.from({ length: 12 }, (_, i) => ({ token: `0x${String(i).padStart(40, '0')}`, symbol: `S${i}`, shares: 1, nvdaValue: i + 1, holders: 1, sends: 1 }));
  const rows = buildTopStocks(totals, { nvdaUsd: 100, quoteToken: NVDA });
  assert.strictEqual(rows.length, 10);
  assert.deepStrictEqual(rows.slice(0, 3).map((r) => r.ticker), ['S11', 'S10', 'S9']);
  assert.strictEqual(rows[9].ticker, 'S2');
});

test('a token missing from the pons list keeps its ledger symbol as its name', () => {
  const [row] = buildTopStocks([{ token: '0xunlisted', symbol: 'XYZ', shares: 1, nvdaValue: 1, holders: 1, sends: 1 }], { nvdaUsd: 1, quoteToken: NVDA });
  assert.strictEqual(row.ticker, 'XYZ');
  assert.strictEqual(row.name, 'XYZ');
});
