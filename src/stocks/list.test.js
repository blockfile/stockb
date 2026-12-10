'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { PONS_STOCKS, resolveStocks } = require('./list');

const NVDA = '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec';

test('the approved list is pons pair list, NVDA at its verified address', () => {
  const nvda = PONS_STOCKS.find((s) => s.symbol === 'NVDA');
  assert.ok(nvda, 'NVDA is on the list');
  assert.strictEqual(nvda.address, NVDA);
  assert.strictEqual(PONS_STOCKS.length, 80, 'the 80 equities pons offers as pairs');
});

test('every address is lowercase and appears once', () => {
  const seen = new Set();
  for (const s of PONS_STOCKS) {
    assert.match(s.address, /^0x[0-9a-f]{40}$/, `${s.symbol} address is lowercase hex`);
    assert.ok(!seen.has(s.address), `${s.symbol} is listed once`);
    seen.add(s.address);
  }
});

test('with no filter, every pons stock is approved', () => {
  assert.strictEqual(resolveStocks('').length, 80);
  assert.strictEqual(resolveStocks(undefined).length, 80);
});

test('a symbol filter narrows the list, case-insensitively', () => {
  const out = resolveStocks('tsla, NVDA ,aapl');
  assert.deepStrictEqual(out.map((s) => s.symbol).sort(), ['AAPL', 'NVDA', 'TSLA']);
});

test('an unknown symbol is an error, not a silent omission', () => {
  // A typo in STOCKS would otherwise quietly stop paying everyone who holds it.
  assert.throws(() => resolveStocks('TSLA,TSLQ'), /TSLQ/);
});
