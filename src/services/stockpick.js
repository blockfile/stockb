'use strict';

// Which stock each holder is paid in, and who shares a swap. Pure: holdings and
// prices come in, decisions come out, nothing is read from the chain here.
//
//   pick:  the approved stock worth the most IN DOLLARS in the holder's own
//          wallet. Dollars, not shares: 30 shares of a $5 stock is less than one
//          share of a $400 stock. A holding under MIN_STOCK_USD does not count,
//          and neither does a stock with no price.
//   group: holders paid in the same stock share one swap. Holders with no pick,
//          or whose pick is NVDA itself, are the default group, paid in NVDA
//          with no swap.
//   small: a group whose NVDA total is under MIN_STOCK_BUY_QUOTE is not worth a
//          swap, so it joins the default group.

const { formatUnits } = require('ethers');

/**
 * @param {Map<string, bigint>|undefined} held  stock address -> raw balance
 * @param {{address:string, symbol:string, decimals:number}[]} stocks
 * @param {Map<string, number>} prices          stock address -> USD
 * @param {{minStockUsd:number, excluded?:Set<string>}} opts
 * @returns {{address:string, symbol:string, usd:number}|null}
 */
function pickStock(held, stocks, prices, { minStockUsd, excluded = new Set() }) {
  if (!held || held.size === 0) return null;
  let best = null;
  for (const s of stocks) {
    if (excluded.has(s.address)) continue;
    const raw = held.get(s.address);
    if (!raw || raw <= 0n) continue;
    const price = prices.get(s.address);
    if (typeof price !== 'number' || !(price > 0)) continue;
    const usd = Number(formatUnits(raw, s.decimals)) * price;
    if (usd < minStockUsd) continue;
    // Ties go to the lower address, so the same inputs always give the same pick.
    if (!best || usd > best.usd || (usd === best.usd && s.address < best.address)) {
      best = { address: s.address, symbol: s.symbol, usd };
    }
  }
  return best;
}

/**
 * @param {object} p
 * @param {{owner:string, amountRaw:string}[]} p.allocations  each holder's NVDA share
 * @param {Map<string, Map<string, bigint>>} p.holdings        lowercase owner -> stock balances
 * @param {bigint} p.minBuyRaw  smallest group NVDA total worth a swap
 * @returns {{groups: {stock:object, members:object[], quoteRaw:bigint}[],
 *            defaultMembers: object[], smallGroups: string[], picks: Map<string, object|null>}}
 */
function planGroups({ allocations, holdings, stocks, prices, quoteToken, minStockUsd, minBuyRaw, excluded }) {
  const byAddress = new Map(stocks.map((s) => [s.address, s]));
  const quote = String(quoteToken).toLowerCase();
  const picks = new Map();
  const groups = new Map();
  const defaultMembers = [];

  for (const a of allocations) {
    const key = String(a.owner).toLowerCase();
    const pick = pickStock(holdings.get(key), stocks, prices, { minStockUsd, excluded });
    picks.set(key, pick);
    if (!pick || pick.address === quote) {
      defaultMembers.push(a);
      continue;
    }
    let g = groups.get(pick.address);
    if (!g) {
      g = { stock: byAddress.get(pick.address), members: [], quoteRaw: 0n };
      groups.set(pick.address, g);
    }
    g.members.push(a);
    g.quoteRaw += BigInt(a.amountRaw);
  }

  const kept = [];
  const smallGroups = [];
  for (const g of groups.values()) {
    if (g.quoteRaw < minBuyRaw) {
      smallGroups.push(g.stock.symbol);
      defaultMembers.push(...g.members);
    } else {
      kept.push(g);
    }
  }
  return { groups: kept, defaultMembers, smallGroups, picks };
}

module.exports = { pickStock, planGroups };
