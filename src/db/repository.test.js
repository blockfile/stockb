'use strict';

const test = require('node:test');
const assert = require('node:assert');
const { MongoMemoryServer } = require('mongodb-memory-server');

let mongod;
let db;
let repo;

test.before(async () => {
  mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB = 'stockb_test';
  process.env.DRY_RUN = 'true';
  delete require.cache[require.resolve('../config')];
  db = require('./index');
  repo = require('./repository');
  await db.connect();
});

test.after(async () => {
  await db.close();
  await mongod.stop();
});

const REAL_TX = `0x${'a'.repeat(64)}`;

test('a page of airdrops comes back newest-first with a cursor', async () => {
  const cycleId = await repo.createCycle({ dryRun: false });
  for (let i = 0; i < 3; i += 1) {
    await repo.addAirdrop({
      cycleId,
      rewardToken: '0xnvda',
      recipient: `0xholder${i}`,
      amountRaw: '1000',
      amountUi: 1.5,
      signature: REAL_TX,
      status: 'ok',
    });
  }

  const page = await repo.getAirdropPage(2, null);
  assert.strictEqual(page.rows.length, 2);
  assert.ok(page.rows[0].id > page.rows[1].id, 'newest first');
  assert.strictEqual(page.nextCursor, String(page.rows[1].id));

  const next = await repo.getAirdropPage(2, page.nextCursor);
  assert.strictEqual(next.rows.length, 1);
  assert.strictEqual(next.nextCursor, null, 'no cursor once the feed is exhausted');
});

test('the distributed total counts only payouts with a real tx hash', async () => {
  const cycleId = await repo.createCycle({ dryRun: true });
  await repo.addAirdrop({
    cycleId,
    rewardToken: '0xsim',
    recipient: '0xa',
    amountRaw: '1',
    amountUi: 99,
    signature: 'airdrop_ka9f2x',
    status: 'ok',
  });
  const totals = await repo.getDistributedTotal('0xsim');
  assert.strictEqual(totals.totalUi, 0, 'a simulated payout must never be counted');
});

test('a simulated payout never reaches the public feed either', async () => {
  const page = await repo.getAirdropPage(50, null);
  assert.ok(
    page.rows.every((r) => /^0x[0-9a-fA-F]{64}$/.test(r.signature)),
    'every served row must carry a real transaction hash'
  );
});

test('a failed send is excluded even when its hash looks real', async () => {
  const cycleId = await repo.createCycle({ dryRun: false });
  await repo.addAirdrop({
    cycleId,
    rewardToken: '0xnvda',
    recipient: '0xreverted',
    amountRaw: '5',
    amountUi: 5,
    signature: `0x${'b'.repeat(64)}`,
    status: 'failed',
  });
  const page = await repo.getAirdropPage(50, null);
  assert.ok(!page.rows.some((r) => r.recipient === '0xreverted'), 'a reverted transfer is not a payout');
});

// ── payouts in several stocks, summed in the one currency they all came from ──

test('a stock payout records the stock, its symbol and the NVDA it stood for', async () => {
  const cycleId = await repo.createCycle({ dryRun: false });
  await repo.addAirdrop({
    cycleId,
    rewardToken: '0xtsla',
    symbol: 'TSLA',
    recipient: '0xholderS',
    amountRaw: '2000',
    amountUi: 0.002,
    quoteRaw: '5000',
    quoteUi: 0.005,
    signature: REAL_TX,
    status: 'ok',
  });
  const page = await repo.getAirdropPage(1, null);
  assert.strictEqual(page.rows[0].symbol, 'TSLA');
  assert.strictEqual(page.rows[0].quote_raw, '5000');
  assert.strictEqual(page.rows[0].quote_ui, 0.005);
});

test('total rewarded sums every payout at the NVDA it stood for, whatever stock was paid', async () => {
  const QUOTE = '0xquote-total-test';
  const before = await repo.getRewardedQuoteTotal(QUOTE);
  const cycleId = await repo.createCycle({ dryRun: false });
  // 2 NVDA paid as NVDA, and 3 NVDA worth paid as a stock.
  await repo.addAirdrop({ cycleId, rewardToken: QUOTE, symbol: 'NVDA', recipient: '0x1', amountRaw: '2', amountUi: 2, signature: REAL_TX, status: 'ok' });
  await repo.addAirdrop({ cycleId, rewardToken: '0xstock-total-test', symbol: 'AAPL', recipient: '0x2', amountRaw: '1', amountUi: 0.9, quoteRaw: '3', quoteUi: 3, signature: REAL_TX, status: 'ok' });
  // Neither a failed send nor a simulated one counts.
  await repo.addAirdrop({ cycleId, rewardToken: '0xstock-total-test', symbol: 'AAPL', recipient: '0x3', amountRaw: '1', amountUi: 1, quoteRaw: '7', quoteUi: 7, signature: null, status: 'failed' });
  await repo.addAirdrop({ cycleId, rewardToken: QUOTE, symbol: 'NVDA', recipient: '0x4', amountRaw: '9', amountUi: 9, signature: 'airdrop_sim', status: 'ok' });

  const total = await repo.getRewardedQuoteTotal(QUOTE);
  assert.ok(Math.abs(total.totalUi - before.totalUi - 5) < 1e-9, '2 NVDA + 3 NVDA worth of AAPL');
});

test('stock totals sum shares, NVDA value and distinct holders per paid token, real payouts only', async () => {
  const QUOTE = '0xquote-top-test';
  const STOCK = '0xstock-top-test';
  const cycleId = await repo.createCycle({ dryRun: false });
  // Two holders paid in the stock, one of them twice.
  await repo.addAirdrop({ cycleId, rewardToken: STOCK, symbol: 'TSLA', recipient: '0xa', amountRaw: '1', amountUi: 0.5, quoteRaw: '2', quoteUi: 2, signature: REAL_TX, status: 'ok' });
  await repo.addAirdrop({ cycleId, rewardToken: STOCK, symbol: 'TSLA', recipient: '0xa', amountRaw: '1', amountUi: 0.25, quoteRaw: '1', quoteUi: 1, signature: REAL_TX, status: 'ok' });
  await repo.addAirdrop({ cycleId, rewardToken: STOCK, symbol: 'TSLA', recipient: '0xb', amountRaw: '1', amountUi: 0.25, quoteRaw: '1', quoteUi: 1, signature: REAL_TX, status: 'ok' });
  // Neither a failed send nor a simulated one counts.
  await repo.addAirdrop({ cycleId, rewardToken: STOCK, symbol: 'TSLA', recipient: '0xc', amountRaw: '9', amountUi: 9, quoteRaw: '9', quoteUi: 9, signature: null, status: 'failed' });
  await repo.addAirdrop({ cycleId, rewardToken: STOCK, symbol: 'TSLA', recipient: '0xd', amountRaw: '9', amountUi: 9, quoteRaw: '9', quoteUi: 9, signature: 'airdrop_sim', status: 'ok' });
  // Written before stock rewards: paid in the quote token itself, no quote_ui or symbol.
  await repo.addAirdrop({ cycleId, rewardToken: QUOTE, recipient: '0xe', amountRaw: '3', amountUi: 3, signature: REAL_TX, status: 'ok' });

  const totals = await repo.getStockTotals(QUOTE);
  assert.deepStrictEqual(totals.find((t) => t.token === STOCK), { token: STOCK, symbol: 'TSLA', shares: 1, nvdaValue: 4, holders: 2, sends: 3 });
  assert.deepStrictEqual(totals.find((t) => t.token === QUOTE), { token: QUOTE, symbol: null, shares: 3, nvdaValue: 3, holders: 1, sends: 1 });
});
