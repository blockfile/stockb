'use strict';

// USD prices for the approved stocks, used for two things: ranking a holder's
// stocks by dollar value, and refusing a swap that fills far below fair price.
//
// DexScreener's batch endpoint takes up to 30 addresses per request and returns
// the pairs it knows for each. A stock is priced from its deepest pair on this
// chain with at least MIN_PAIR_LIQUIDITY_USD behind it: a dust pool quotes a
// price as readily as a real market does.
//
// A failed batch leaves its stocks unpriced rather than failing the cycle. An
// unpriced stock cannot be picked, so its holders get their next stock or NVDA.

const config = require('../config');
const { fetchJson } = require('./fetchJson');

const BATCH = 30;

/** Pure: DexScreener pairs -> Map(lowercase base token -> USD price). */
function priceMap(pairs, { chainId = config.dexscreenerChainId, minLiquidityUsd = config.minPairLiquidityUsd } = {}) {
  const best = new Map(); // address -> { price, liq }
  for (const p of Array.isArray(pairs) ? pairs : []) {
    if (!p || p.chainId !== chainId || !p.baseToken || !p.baseToken.address) continue;
    const price = Number(p.priceUsd);
    const liq = Number(p.liquidity && p.liquidity.usd) || 0;
    if (!Number.isFinite(price) || !(price > 0) || liq < minLiquidityUsd) continue;
    const key = p.baseToken.address.toLowerCase();
    const cur = best.get(key);
    if (!cur || liq > cur.liq) best.set(key, { price, liq });
  }
  return new Map([...best].map(([k, v]) => [k, v.price]));
}

/**
 * @param {string[]} addresses
 * @returns {Promise<{prices: Map<string, number>, failed: string[]}>}
 */
async function fetchStockPrices(addresses, { fetchFn = fetchJson, chainId = config.dexscreenerChainId } = {}) {
  const prices = new Map();
  const failed = [];
  const list = [...new Set(addresses.map((a) => String(a).toLowerCase()))];
  for (let i = 0; i < list.length; i += BATCH) {
    const batch = list.slice(i, i + BATCH);
    try {
      const data = await fetchFn(`https://api.dexscreener.com/tokens/v1/${chainId}/${batch.join(',')}`, {
        headers: { accept: 'application/json' },
      });
      for (const [k, v] of priceMap(data, { chainId })) prices.set(k, v);
    } catch (err) {
      console.warn(`[stocks] price batch failed (${err.message}) — ${batch.length} stocks unpriced this cycle`);
      failed.push(...batch);
    }
  }
  return { prices, failed };
}

module.exports = { priceMap, fetchStockPrices, BATCH };
