'use strict';

// Every eligible holder's balance of every approved stock, read through
// Multicall3 (deployed on chain 4663 at the canonical address).
//
// It is holders x stocks calls - 1,000 holders and 80 stocks is 80,000 - so
// they go out in batches, each one eth_call. A call that fails reads as "holds
// none of that stock": a holder then gets their next stock or NVDA, which is
// better than failing every holder's payout over one bad read.

const { Contract, Interface, AbiCoder } = require('ethers');
const config = require('../config');
const { provider } = require('./provider');

const ERC20 = new Interface(['function balanceOf(address) view returns (uint256)']);
const MULTICALL3_ABI = [
  'function aggregate3((address target, bool allowFailure, bytes callData)[] calls) view returns ((bool success, bytes returnData)[])',
];
const coder = AbiCoder.defaultAbiCoder();

/** The real batch reader: one Multicall3 eth_call per batch. */
async function multicallAggregate(calls) {
  const mc = new Contract(config.multicall3, MULTICALL3_ABI, provider);
  const res = await mc.aggregate3.staticCall(calls.map((c) => ({ target: c.target, allowFailure: true, callData: c.callData })));
  return res.map((r) => ({ success: r.success, returnData: r.returnData }));
}

/**
 * @param {string[]} owners
 * @param {string[]} stockAddresses
 * @returns {Promise<Map<string, Map<string, bigint>>>} lowercase owner -> stock -> raw (nonzero only)
 */
async function readStockBalances(owners, stockAddresses, { aggregate = multicallAggregate, batchSize = config.stockBalanceBatch } = {}) {
  const calls = [];
  for (const owner of owners) {
    for (const stock of stockAddresses) {
      calls.push({ owner: owner.toLowerCase(), stock: stock.toLowerCase(), target: stock, callData: ERC20.encodeFunctionData('balanceOf', [owner]) });
    }
  }

  const out = new Map();
  const size = Math.max(1, batchSize | 0);
  for (let i = 0; i < calls.length; i += size) {
    const batch = calls.slice(i, i + size);
    const results = await aggregate(batch);
    batch.forEach((c, j) => {
      const r = results[j];
      if (!r || !r.success || !r.returnData || r.returnData === '0x') return;
      let raw;
      try {
        [raw] = coder.decode(['uint256'], r.returnData);
      } catch {
        return;
      }
      if (raw <= 0n) return;
      if (!out.has(c.owner)) out.set(c.owner, new Map());
      out.get(c.owner).set(c.stock, raw);
    });
  }
  return out;
}

module.exports = { readStockBalances, multicallAggregate };
