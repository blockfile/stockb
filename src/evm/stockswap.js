'use strict';

// Buy one group's stock with NVDA, through Uniswap v3 SwapRouter02.
//
// The route was chosen and checked against fair price while planning
// (services/stockplan.js). Here it is quoted ONCE more right before sending,
// and the floor is set SLIPPAGE under that fresh quote: the plan may be a few
// seconds old, and a floor of zero would hand the whole swap to a sandwich.
//
// Before the first buy of a stock, its bytecode is checked against the beacon
// proxy every genuine Robinhood stock shares. The list came from pons, and a
// symbol or a list proves nothing on a chain with impostor stock tokens.
//
// What holders receive is the measured balance change, never the quote.

const { Contract, formatUnits } = require('ethers');
const config = require('../config');
const { provider, wallet } = require('./provider');
const { erc20 } = require('./erc20');
const { sendTx } = require('./send');
const { checkQuoteToken } = require('./tokens');
const { ensureRouterAllowance } = require('./gasswap');
const { quoterV2 } = require('./stockroute');

const ROUTER_ABI = [
  'function exactInput((bytes path, address recipient, uint256 amountIn, uint256 amountOutMinimum) params) payable returns (uint256 amountOut)',
];

const verified = new Set();

/** Pure: the least the swap may return, `slippageBps` under `quoted`. */
function minOutFor(quoted, slippageBps) {
  return (BigInt(quoted) * BigInt(10000 - Math.round(slippageBps))) / 10000n;
}

function fakeSig(prefix) {
  return `${prefix}_${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
}

/**
 * @param {{stock: {symbol:string, address:string, decimals:number},
 *          route: {path:string, out:bigint}, amountInRaw: bigint}} p
 * @returns {Promise<{bought:boolean, boughtRaw:bigint, signature:string|null,
 *                    skipped?:boolean, reason?:string, error?:string}>}
 */
async function buyStock({ stock, route, amountInRaw }) {
  const base = { bought: false, boughtRaw: 0n, signature: null };
  const amountIn = BigInt(amountInRaw);
  if (amountIn <= 0n) return { ...base, skipped: true, reason: 'nothing to spend' };

  if (config.dryRun) {
    const out = BigInt(route.out);
    return { bought: out > 0n, boughtRaw: out, signature: fakeSig('stockswap') };
  }

  try {
    if (!verified.has(stock.address)) {
      const check = await checkQuoteToken(stock.address);
      if (!check.ok) throw new Error(`refusing to buy ${stock.symbol}: ${check.reason}`);
      verified.add(stock.address);
    }

    await ensureRouterAllowance(amountIn);

    const fresh = BigInt(await quoterV2(route.path, amountIn));
    if (fresh <= 0n) throw new Error(`the ${stock.symbol} route quotes zero now`);
    const amountOutMinimum = minOutFor(fresh, config.stockSlippageBps);

    const token = erc20(stock.address, provider);
    const before = await token.balanceOf(wallet.address);
    const router = new Contract(config.v3Router, ROUTER_ABI, wallet);
    const params = { path: route.path, recipient: wallet.address, amountIn, amountOutMinimum };
    const tx = await sendTx(() => router.exactInput(params));
    await tx.wait();
    const after = await token.balanceOf(wallet.address);
    const boughtRaw = after > before ? after - before : 0n;

    console.log(
      `[tx] bought ${formatUnits(boughtRaw, stock.decimals)} ${stock.symbol} for ` +
        `${formatUnits(amountIn, config.quoteDecimals)} ${config.quoteSymbol}: ${tx.hash}`
    );
    return { bought: boughtRaw > 0n, boughtRaw, signature: tx.hash };
  } catch (err) {
    const error = err && (err.shortMessage || err.message) ? err.shortMessage || err.message : String(err);
    console.error(`[stockswap] ${stock.symbol}: ${error}`);
    return { ...base, error };
  }
}

module.exports = { buyStock, minOutFor, ROUTER_ABI };
