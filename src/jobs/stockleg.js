'use strict';

// The stock part of the reward leg: pay each holder in the stock they hold.
//
//   plan    who is paid in what, and through which route   (services/stockplan)
//   buy     one swap per stock group, NVDA -> stock          (evm/stockswap)
//   pay     that group's stock, split by each member's NVDA share
//
// Whoever is left - no stock, a group too small to swap, a buy that failed -
// is handed back as `defaultAllocations` and paid NVDA by the caller, so no
// failure here can cost a holder their payout. A failed plan pays everyone NVDA.

const { formatUnits, parseUnits } = require('ethers');
const config = require('../config');
const repo = require('../db/repository');
const { planStockRewards } = require('../services/stockplan');
const { fetchStockPrices } = require('../services/stockprices');
const { scaleAllocations } = require('../services/distribution');
const { readStockBalances } = require('../evm/stockbalances');
const { findBestRoute } = require('../evm/stockroute');
const { buyStock } = require('../evm/stockswap');
const { airdropToken } = require('../evm/airdrop');
const { toUnitString } = require('../evm/units');
const sim = require('../evm/simstocks');

function deps() {
  if (config.dryRun) {
    return {
      readBalances: sim.readBalances,
      getPrices: sim.getPrices,
      findRoute: sim.findRoute({ quote: config.quoteTokenAddress, quoteDecimals: config.quoteDecimals }),
    };
  }
  return {
    readBalances: (owners, stocks) => readStockBalances(owners, stocks),
    getPrices: (addresses) => fetchStockPrices(addresses),
    findRoute: ({ stock, amountIn }) =>
      findBestRoute({ quote: config.quoteTokenAddress, stock, amountIn, hubs: [config.wethAddress, config.usdgAddress] }),
  };
}

const ui = (raw, decimals = config.quoteDecimals) => Number(formatUnits(BigInt(raw), decimals));

/**
 * @param {number} cycleId
 * @param {{allocations: {owner:string, amountRaw:string}[], log: (m:string) => void}} p
 *        allocations: every eligible holder's NVDA share, in NVDA base units
 * @returns {Promise<{defaultAllocations: object[], recipients:number, sent:number, failed:number}>}
 */
async function runStockLeg(cycleId, { allocations, log }) {
  let plan;
  try {
    plan = await planStockRewards({
      allocations,
      stocks: config.stocks,
      quoteToken: config.quoteTokenAddress,
      quoteDecimals: config.quoteDecimals,
      minStockUsd: config.minStockUsd,
      minBuyRaw: parseUnits(toUnitString(config.minStockBuyQuote, config.quoteDecimals), config.quoteDecimals),
      maxLossPct: config.maxStockBuyLossPct,
      ...deps(),
    });
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    log(`stock plan failed (${message}) — everyone is paid ${config.quoteSymbol} this cycle`);
    await repo.addStep({ cycleId, name: 'stock-plan', status: 'failed', detail: { error: message } });
    return { defaultAllocations: allocations, recipients: 0, sent: 0, failed: 0 };
  }

  await repo.addStep({
    cycleId,
    name: 'stock-plan',
    status: 'ok',
    detail: {
      groups: plan.groups.map((g) => ({
        symbol: g.stock.symbol,
        token: g.stock.address,
        holders: g.members.length,
        quote: ui(g.quoteRaw),
        fees: g.route.fees,
      })),
      paidInQuote: plan.defaultMembers.length,
      smallGroups: plan.smallGroups,
      unbuyable: plan.unbuyable,
      ...(plan.reason ? { reason: plan.reason } : {}),
    },
  });
  const summary = plan.groups.map((g) => `${g.stock.symbol}×${g.members.length}`).join(', ') || 'none';
  log(`stock groups: ${summary}; ${plan.defaultMembers.length} paid ${config.quoteSymbol}${plan.reason ? ` (${plan.reason})` : ''}`);
  for (const u of plan.unbuyable) log(`  ${u.symbol} skipped: ${u.reason}`);
  if (plan.smallGroups.length) log(`  too small to swap, paid ${config.quoteSymbol}: ${plan.smallGroups.join(', ')}`);

  const defaultAllocations = [...plan.defaultMembers];
  let recipients = 0;
  let sent = 0;
  let failed = 0;

  for (const g of plan.groups) {
    const buy = await buyStock({ stock: g.stock, route: g.route, amountInRaw: g.quoteRaw });
    await repo.addStep({
      cycleId,
      name: 'stock-swap',
      status: buy.bought ? 'ok' : 'failed',
      signature: buy.signature,
      detail: {
        symbol: g.stock.symbol,
        token: g.stock.address,
        quoteSpent: ui(g.quoteRaw),
        bought: ui(buy.boughtRaw, g.stock.decimals),
        path: g.route.path,
        fees: g.route.fees,
        holders: g.members.length,
        ...(buy.error ? { error: buy.error } : {}),
        ...(buy.reason ? { reason: buy.reason } : {}),
      },
    });
    if (!buy.bought) {
      // The NVDA was not spent, so these holders are paid it instead.
      log(`${g.stock.symbol} buy failed (${buy.error || buy.reason}) — its ${g.members.length} holders are paid ${config.quoteSymbol}`);
      defaultAllocations.push(...g.members);
      continue;
    }

    const payout = scaleAllocations(g.members, buy.boughtRaw);
    const air = await airdropToken({ rewardToken: g.stock.address, symbol: g.stock.symbol, allocations: payout, cycleId });
    await repo.addStep({
      cycleId,
      name: 'airdrop',
      status: air.failed ? 'failed' : 'ok',
      detail: {
        token: g.stock.address,
        symbol: g.stock.symbol,
        quoteAmount: ui(g.quoteRaw),
        rewardAmount: ui(buy.boughtRaw, g.stock.decimals),
        recipients: payout.length,
        sent: air.sent,
        failed: air.failed,
      },
    });
    log(`airdrop ${g.stock.symbol} sent=${air.sent} failed=${air.failed}`);
    recipients += payout.length;
    sent += air.sent;
    failed += air.failed;
  }

  return { defaultAllocations, recipients, sent, failed };
}

module.exports = { runStockLeg };
