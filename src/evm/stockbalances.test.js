'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { Interface, AbiCoder } = require('ethers');
const { readStockBalances } = require('./stockbalances');

const ERC20 = new Interface(['function balanceOf(address) view returns (uint256)']);
const coder = AbiCoder.defaultAbiCoder();

const A = '0x00000000000000000000000000000000000000AA';
const B = '0x00000000000000000000000000000000000000bb';
const TSLA = '0x000000000000000000000000000000000000000b';
const GME = '0x000000000000000000000000000000000000000c';

// A fake Multicall3: answers balanceOf from a table, and records batch sizes.
function fakeAggregate(table, { failFor = [] } = {}) {
  const sizes = [];
  const fn = async (calls) => {
    sizes.push(calls.length);
    return calls.map((c) => {
      const [owner] = ERC20.decodeFunctionData('balanceOf', c.callData);
      const key = `${c.target.toLowerCase()}|${owner.toLowerCase()}`;
      if (failFor.includes(key)) return { success: false, returnData: '0x' };
      return { success: true, returnData: coder.encode(['uint256'], [table[key] || 0n]) };
    });
  };
  fn.sizes = sizes;
  return fn;
}

test('every holder x stock balance is read, keyed by lowercase owner', async () => {
  const aggregate = fakeAggregate({ [`${TSLA}|${A.toLowerCase()}`]: 5n, [`${GME}|${B}`]: 7n });
  const out = await readStockBalances([A, B], [TSLA, GME], { aggregate });
  assert.strictEqual(out.get(A.toLowerCase()).get(TSLA), 5n);
  assert.strictEqual(out.get(B).get(GME), 7n);
});

test('a zero balance is left out, so "holds nothing" is an empty entry', async () => {
  const out = await readStockBalances([A], [TSLA, GME], { aggregate: fakeAggregate({}) });
  assert.strictEqual(out.has(A.toLowerCase()), false);
});

test('a failed call reads as no holding instead of failing the cycle', async () => {
  const aggregate = fakeAggregate({ [`${GME}|${A.toLowerCase()}`]: 3n }, { failFor: [`${TSLA}|${A.toLowerCase()}`] });
  const out = await readStockBalances([A], [TSLA, GME], { aggregate });
  assert.strictEqual(out.get(A.toLowerCase()).has(TSLA), false);
  assert.strictEqual(out.get(A.toLowerCase()).get(GME), 3n);
});

test('calls are sent in batches, so 1,000 holders x 80 stocks is not one giant call', async () => {
  const aggregate = fakeAggregate({});
  const owners = Array.from({ length: 7 }, (_, i) => `0x${(i + 1).toString(16).padStart(40, '0')}`);
  await readStockBalances(owners, [TSLA, GME], { aggregate, batchSize: 5 });
  assert.deepStrictEqual(aggregate.sizes, [5, 5, 4]);
});
