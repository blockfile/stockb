'use strict';

// Find how to buy a stock with NVDA: the Uniswap v3 path that returns the most.
//
// Pons buys pair stocks the same way, through the same SwapRouter02 this bot
// already uses for gas, but it asks its own server for the path - and on
// 2026-12-10 that server quoted COST, MRNA and SGOV at a millionth of their
// price. So the bot finds its own: every candidate path is quoted on chain with
// QuoterV2 (an eth_call, nothing is sent) and the best one wins. Measured over
// pons's 80 stocks that matched or beat pons's route every time.
//
// Candidates: NVDA -> stock directly, and through WETH or USDG, at every fee
// tier. A path whose pool does not exist just fails to quote and is skipped.

const { solidityPacked, Contract } = require('ethers');
const config = require('../config');
const { provider } = require('./provider');

const FEE_TIERS = [100, 500, 3000, 10000];
// NVDA's own pools against the hubs are deep at 500 and 3000; the other tiers
// add quotes without adding routes.
const HUB_ENTRY_FEES = [500, 3000];

const QUOTER_ABI = [
  'function quoteExactInput(bytes path, uint256 amountIn) returns (uint256 amountOut, uint160[] sqrtPriceX96AfterList, uint32[] initializedTicksCrossedList, uint256 gasEstimate)',
];

/** Pure: tokens + fees -> the packed path SwapRouter02 and QuoterV2 take. */
function encodePath(tokens, fees) {
  if (fees.length !== tokens.length - 1) throw new Error('a path needs one fee per hop');
  const types = [];
  const values = [];
  tokens.forEach((t, i) => {
    types.push('address');
    values.push(t);
    if (i < fees.length) {
      types.push('uint24');
      values.push(fees[i]);
    }
  });
  return solidityPacked(types, values).toLowerCase();
}

/** Pure: every path worth quoting from `quote` to `stock`. */
function candidatePaths({ quote, stock, hubs }) {
  const out = FEE_TIERS.map((f) => ({ tokens: [quote, stock], fees: [f] }));
  for (const hub of hubs) {
    if (!hub || hub === quote || hub === stock) continue;
    for (const entry of HUB_ENTRY_FEES) {
      for (const f of FEE_TIERS) out.push({ tokens: [quote, hub, stock], fees: [entry, f] });
    }
  }
  return out;
}

/** The real quote: QuoterV2.quoteExactInput as an eth_call. */
async function quoterV2(path, amountIn) {
  const quoter = new Contract(config.v3Quoter, QUOTER_ABI, provider);
  const r = await quoter.quoteExactInput.staticCall(path, amountIn);
  return r.amountOut;
}

/**
 * @returns {Promise<{tokens:string[], fees:number[], path:string, out:bigint}|null>}
 */
async function findBestRoute({ quote, stock, amountIn, hubs, quoteFn = quoterV2 }) {
  // All candidates at once: 20 sequential eth_calls is ~4s per stock group.
  const quoted = await Promise.all(
    candidatePaths({ quote, stock, hubs }).map(async (c) => {
      const path = encodePath(c.tokens, c.fees);
      try {
        return { ...c, path, out: BigInt(await quoteFn(path, amountIn)) };
      } catch {
        return null; // no pool at this tier, or no liquidity
      }
    })
  );
  // In candidate order, so a tie goes to the same path every time.
  let best = null;
  for (const r of quoted) if (r && r.out > 0n && (!best || r.out > best.out)) best = r;
  return best;
}

const PRICE_SCALE = 1_000_000_000; // prices to 1e-9 USD

/**
 * Pure: how much stock `amountIn` of NVDA should buy at the dollar prices.
 * 0 when either price is missing: the fair amount is unknown.
 */
function fairOut({ amountIn, quoteDecimals, stockDecimals, quoteUsd, stockUsd }) {
  if (!(Number.isFinite(quoteUsd) && quoteUsd > 0 && Number.isFinite(stockUsd) && stockUsd > 0)) return 0n;
  const q = BigInt(Math.round(quoteUsd * PRICE_SCALE));
  const s = BigInt(Math.round(stockUsd * PRICE_SCALE));
  if (q <= 0n || s <= 0n) return 0n;
  return (BigInt(amountIn) * q * 10n ** BigInt(stockDecimals)) / (s * 10n ** BigInt(quoteDecimals));
}

/** Pure: is `out` within `maxLossPct` of `fair`? An unknown fair (0) never is. */
function isFairFill(out, fair, maxLossPct) {
  if (BigInt(fair) <= 0n) return false;
  const floorBps = 10000n - BigInt(Math.round(maxLossPct * 100));
  return BigInt(out) * 10000n >= BigInt(fair) * floorBps;
}

module.exports = { encodePath, candidatePaths, findBestRoute, quoterV2, fairOut, isFairFill, FEE_TIERS };
