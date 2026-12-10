'use strict';

// DRY_RUN stand-ins for the three reads the stock leg makes, so a rehearsal
// exercises the whole stock path with no RPC and no DexScreener.
//
// The simulated holders are the ones holders.js invents for a dry run:
// 0x1111 holds some TSLA and a little NVDA (TSLA is worth more, so it is paid
// TSLA); everyone else holds nothing (paid NVDA).

const { fairOut } = require('./stockroute');

const SIM_HOLDINGS = {
  '0x1111111111111111111111111111111111111111': {
    '0x322f0929c4625ed5bad873c95208d54e1c003b2d': 2n * 10n ** 18n, // 2 TSLA
    '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec': 10n ** 18n, // 1 NVDA
  },
};

// Roughly the live prices on 2026-12-10, so a rehearsal's numbers are the right
// order of magnitude.
const SIM_PRICES = {
  '0xd0601ce157db5bdc3162bbac2a2c8af5320d9eec': 128,
  '0x322f0929c4625ed5bad873c95208d54e1c003b2d': 357,
};

async function readBalances(owners, stockAddresses) {
  const wanted = new Set(stockAddresses.map((a) => a.toLowerCase()));
  const out = new Map();
  for (const owner of owners) {
    const held = SIM_HOLDINGS[owner.toLowerCase()];
    if (!held) continue;
    const m = new Map(Object.entries(held).filter(([a]) => wanted.has(a)));
    if (m.size) out.set(owner.toLowerCase(), m);
  }
  return out;
}

async function getPrices(addresses) {
  const prices = new Map();
  for (const a of addresses) prices.set(a.toLowerCase(), SIM_PRICES[a.toLowerCase()] ?? 100);
  return { prices, failed: [] };
}

/** A route that fills 0.3% under fair price, like a real two-hop v3 swap. */
function findRoute({ quote, quoteDecimals = 18 }) {
  return async ({ stock, amountIn }) => {
    const { prices } = await getPrices([quote, stock]);
    const fair = fairOut({
      amountIn,
      quoteDecimals,
      stockDecimals: 18,
      quoteUsd: prices.get(quote.toLowerCase()),
      stockUsd: prices.get(stock.toLowerCase()),
    });
    return { tokens: [quote, stock], fees: [500], path: `0xsim${stock.slice(2)}`, out: (fair * 997n) / 1000n };
  };
}

module.exports = { readBalances, getPrices, findRoute, SIM_HOLDINGS, SIM_PRICES };
