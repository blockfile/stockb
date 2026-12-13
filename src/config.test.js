'use strict';

const test = require('node:test');
const assert = require('node:assert');

// config reads process.env at require time, so each case re-requires it.
//
// The keys below are CLEARED before each case rather than merely overridden.
// Without that, a case asserting a rejected value leaves that value in the
// environment and every later case inherits it — which showed up as three
// unrelated tests failing after a split-validation test was added.
const OWNED = [
  'REWARD_PCT', 'BURN_PCT', 'GAS_PCT', 'TRIGGER_MODE', 'CLAIM_EVERY_USD', 'DEV_PAYOUT_ADDRESS',
  'POLL_SCHEDULE', 'TRIGGER_SCHEDULE', 'CLAIM_EVERY_TOKENS',
  'STOCK_REWARDS', 'STOCKS', 'MIN_STOCK_USD', 'MIN_STOCK_BUY_QUOTE', 'MAX_STOCK_BUY_LOSS_PCT', 'STOCK_SLIPPAGE_BPS',
  'EXPLORER_TX_BASE',
];

function loadConfig(env = {}) {
  for (const k of OWNED) delete process.env[k];
  for (const [k, v] of Object.entries(env)) process.env[k] = v;
  delete require.cache[require.resolve('./config')];
  return require('./config');
}

test('the default 80/10/10 split leaves no dev cut at all', () => {
  // 80 to holders as NVDA, 10 buys STOCKB and burns it, 10 pays the gas.
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.strictEqual(config.rewardPct, 80);
  assert.strictEqual(config.burnPct, 10);
  assert.strictEqual(config.gasPct, 10);
  assert.strictEqual(config.devPct, 0);
});

test('the dev cut is whatever the other three legs leave behind', () => {
  const config = loadConfig({ REWARD_PCT: '60', BURN_PCT: '20', GAS_PCT: '10', DRY_RUN: 'true' });
  assert.strictEqual(config.devPct, 10);
});

test('a fractional split leaves no floating-point dust in the dev cut', () => {
  const config = loadConfig({ REWARD_PCT: '80.1', BURN_PCT: '0', GAS_PCT: '0', DRY_RUN: 'true' });
  assert.strictEqual(config.devPct, 19.9); // not 19.900000000000006
});

test('an out-of-range split is rejected outright', () => {
  assert.throws(() => loadConfig({ REWARD_PCT: '140', BURN_PCT: '0', GAS_PCT: '0', DRY_RUN: 'true' }), /REWARD_PCT/);
  assert.throws(() => loadConfig({ REWARD_PCT: '10', BURN_PCT: '140', GAS_PCT: '0', DRY_RUN: 'true' }), /BURN_PCT/);
});

test('legs that together exceed the claim are refused', () => {
  // Otherwise the bot would try to spend more than it claimed and the dev
  // remainder would silently go negative.
  assert.throws(
    () => loadConfig({ REWARD_PCT: '80', BURN_PCT: '30', GAS_PCT: '0', DRY_RUN: 'true' }),
    /exceeds 100/
  );
  assert.throws(
    () => loadConfig({ REWARD_PCT: '65', BURN_PCT: '25', GAS_PCT: '20', DRY_RUN: 'true' }),
    /exceeds 100/
  );
  assert.throws(
    () => loadConfig({ GAS_PCT: '140', DRY_RUN: 'true' }),
    /GAS_PCT/
  );
});

test('the trigger defaults to every 1 NVDA — no dollar gate, no price needed', () => {
  // No split overrides here — this case is about the trigger, and pinning a
  // REWARD_PCT that no longer fits the other defaults made it fail on the split.
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.strictEqual(config.triggerMode, 'token');
  assert.strictEqual(config.claimEveryTokens, 1);
});

test('an unknown TRIGGER_MODE falls back to the default rather than throwing', () => {
  const config = loadConfig({ TRIGGER_MODE: 'nonsense', DRY_RUN: 'true' });
  assert.strictEqual(config.triggerMode, 'token');
});

test('accumulation mode is still a setting away', () => {
  const config = loadConfig({ TRIGGER_MODE: 'accumulation', CLAIM_EVERY_USD: '224', DRY_RUN: 'true' });
  assert.strictEqual(config.triggerMode, 'accumulation');
  assert.strictEqual(config.claimEveryUsd, 224);
});

test('DRY_RUN generates an ephemeral wallet when no key is set', () => {
  process.env.WALLET_PRIVATE_KEY = '';
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.ok(config.wallet);
  assert.strictEqual(config.walletIsEphemeral, true);
});

test('a live run with no key is refused — on ACCESS, not on require', () => {
  // Requiring config must never throw: server.js requires it and signs
  // nothing, so an eager wallet lookup crash-looped the public API over a key
  // it does not use. The refusal still happens, just at the point of use.
  process.env.WALLET_PRIVATE_KEY = '';
  let config;
  assert.doesNotThrow(() => {
    config = loadConfig({ DRY_RUN: 'false' });
  }, 'requiring config must not need a wallet');
  assert.throws(() => config.wallet, /WALLET_PRIVATE_KEY/);
  process.env.DRY_RUN = 'true';
});

test('the wallet is not enumerable, so serialising config cannot trigger it', () => {
  // A spread or JSON.stringify of config elsewhere must not resolve the wallet
  // — and therefore must not throw — in a process that never wanted one.
  process.env.WALLET_PRIVATE_KEY = '';
  const config = loadConfig({ DRY_RUN: 'false' });
  assert.ok(!Object.keys(config).includes('wallet'));
  assert.doesNotThrow(() => JSON.stringify(config));
  process.env.DRY_RUN = 'true';
});

test('there is no time window: the poll and the trigger both run every minute', () => {
  // The 1 NVDA gate is the only condition, so a payout lands within a minute of
  // the fees reaching it. The schedules are still two settings, so a window
  // (e.g. hourly) is a one-value change.
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.strictEqual(config.pollSchedule, '* * * * *');
  assert.strictEqual(config.triggerSchedule, '* * * * *');
});

test('the trigger cadence is an ordinary cron string, so any interval works', () => {
  // "Every 30 minutes" and "every 20 minutes" are the ones actually asked for.
  assert.strictEqual(loadConfig({ TRIGGER_SCHEDULE: '*/30 * * * *', DRY_RUN: 'true' }).triggerSchedule, '*/30 * * * *');
  assert.strictEqual(loadConfig({ TRIGGER_SCHEDULE: '*/20 * * * *', DRY_RUN: 'true' }).triggerSchedule, '*/20 * * * *');
});

test('the log chunk fits the strictest RPC we have met, not the most generous', () => {
  // QuickNode answers anything over 10,000 blocks with
  // `eth_getLogs is limited to a 10,000 range` as a 413. A default tuned to the
  // public RPC's 50,000 made the holder index unusable on the provider actually
  // in production — it failed loudly and fell back, but never once worked.
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.ok(config.holderIndexChunk <= 10_000, `must fit a 10,000 cap, got ${config.holderIndexChunk}`);
  assert.ok(config.holderIndexChunk >= 1_000, 'but not so small the backfill takes forever');
});

test('stock rewards are on by default, over all 80 pons stocks', () => {
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.strictEqual(config.stockRewards, true);
  assert.strictEqual(config.stocks.length, 80);
  assert.strictEqual(config.minStockUsd, 5);
  assert.strictEqual(config.minStockBuyQuote, 0.01);
  assert.strictEqual(config.maxStockBuyLossPct, 5);
  assert.strictEqual(config.stockSlippageBps, 100);
  assert.ok(config.stockBalanceBatch > 0, 'a positive Multicall3 batch size');
});

test('the v3 quoter, USDG and Multicall3 default to the verified chain-4663 addresses', () => {
  const config = loadConfig({ DRY_RUN: 'true' });
  assert.strictEqual(config.v3Quoter, '0x33e885ed0ec9bf04ecfb19341582aadcb4c8a9e7');
  assert.strictEqual(config.usdgAddress, '0x5fc5360d0400a0fd4f2af552add042d716f1d168');
  assert.strictEqual(config.multicall3, '0xca11bde05977b3631167028862be2a173976ca11');
});

test('STOCKS narrows the approved list', () => {
  const config = loadConfig({ DRY_RUN: 'true', STOCKS: 'TSLA,AAPL' });
  assert.deepStrictEqual(config.stocks.map((s) => s.symbol), ['TSLA', 'AAPL']);
});

test('STOCK_REWARDS=false turns the feature off: everyone is paid NVDA as before', () => {
  const config = loadConfig({ DRY_RUN: 'true', STOCK_REWARDS: 'false' });
  assert.strictEqual(config.stockRewards, false);
});

test('payout links point at Robinhood Chain\'s etherscan by default', () => {
  assert.strictEqual(loadConfig({ DRY_RUN: 'true' }).explorerTxBase, 'https://robin.etherscan.io/tx/');
});

test('EXPLORER_TX_BASE overrides it, with the trailing slash added', () => {
  assert.strictEqual(loadConfig({ DRY_RUN: 'true', EXPLORER_TX_BASE: 'https://example.org/tx' }).explorerTxBase, 'https://example.org/tx/');
});
