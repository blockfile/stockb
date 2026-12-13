'use strict';

// GET /top-stocks: the stocks given away most so far, read from the bot's own
// payout ledger (real on-chain payouts only, like the rewards feed).
//
// The dollar figure is the NVDA each payout stood for at TODAY's NVDA price, the
// same valuation /stats uses for its total rewarded, so the two never disagree.

const config = require('../config');
const repo = require('../db/repository');
const { PONS_STOCKS } = require('../stocks/list');
const { getQuotePrice } = require('./quoteprice');
const { cached } = require('./cache');

const TOP_N = 10;
const BY_ADDRESS = new Map(PONS_STOCKS.map((s) => [s.address, s]));

const cents = (n) => Math.round(n * 100) / 100;

/** Pure: ledger totals -> the site's rows, biggest first, top ten. */
function buildTopStocks(totals, { nvdaUsd = null, quoteToken = config.quoteTokenAddress, limit = TOP_N } = {}) {
  const priced = Number.isFinite(nvdaUsd) && nvdaUsd > 0;
  return totals
    .map((t) => {
      const token = String(t.token || '').toLowerCase();
      const listed = BY_ADDRESS.get(token);
      // Rows written before stock rewards have no symbol; they were all paid in the quote token.
      const ticker = t.symbol || (listed && listed.symbol) || (token === String(quoteToken).toLowerCase() ? config.rewardSymbol : '?');
      return {
        ticker,
        name: listed ? listed.name : ticker,
        token,
        shares: t.shares,
        nvdaValue: t.nvdaValue,
        usd: priced ? cents(t.nvdaValue * nvdaUsd) : null,
        holders: t.holders,
      };
    })
    .sort((a, b) => b.nvdaValue - a.nvdaValue || a.ticker.localeCompare(b.ticker))
    .slice(0, limit);
}

async function fetchTopStocks() {
  if (!config.tokenAddress) return []; // pre-launch: nothing paid out yet
  const [totals, price] = await Promise.all([
    repo.getStockTotals(config.quoteTokenAddress),
    getQuotePrice().then((p) => p.priceUsd).catch(() => null),
  ]);
  return buildTopStocks(totals, { nvdaUsd: price });
}

// The site polls this on the same cadence as the rewards feed.
const getTopStocks = cached(config.feedTtlMs, fetchTopStocks);

module.exports = { buildTopStocks, getTopStocks, TOP_N };
