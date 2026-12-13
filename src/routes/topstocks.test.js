'use strict';

process.env.DRY_RUN = 'true';

const test = require('node:test');
const assert = require('node:assert');
const { presentTopStocks } = require('./topstocks');

const ROW = { ticker: 'TSLA', name: 'Tesla', token: '0xtsla', shares: 0.07, nvdaValue: 0.2, usd: 25.51, holders: 1 };

test('the list is served under `data`, which the StockB site reads first', () => {
  // Its normaliser takes an array at data -> stocks -> top -> items and throws
  // "Top stocks response is not a list" on anything else.
  const out = presentTopStocks([ROW]);
  assert.deepStrictEqual(out.data, [ROW]);
  assert.deepStrictEqual(out.stocks, [ROW]);
});

test('nothing paid yet is an empty list, not an error', () => {
  assert.deepStrictEqual(presentTopStocks([]).data, []);
});
