'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { buildToken } = require('./token');

test('ticker carries the "$" the site displays; symbol does not', () => {
  const out = buildToken({ name: 'StockB', symbol: 'STOCKB', tokenAddress: '0xabc' });
  assert.strictEqual(out.ticker, '$STOCKB');
  assert.strictEqual(out.symbol, 'STOCKB');
  assert.strictEqual(out.name, 'StockB');
  assert.strictEqual(out.contractAddress, '0xabc');
  assert.strictEqual(out.chain, 'Robinhood Chain');
});

test('pre-launch the contract address is null, not an empty string', () => {
  assert.strictEqual(buildToken({ name: 'StockB', symbol: 'STOCKB', tokenAddress: null }).contractAddress, null);
});
