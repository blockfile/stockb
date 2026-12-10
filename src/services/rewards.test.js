'use strict';

process.env.DRY_RUN = 'true';

const test = require('node:test');
const assert = require('node:assert');
const { MongoMemoryServer } = require('mongodb-memory-server');
const { EMPTY } = require('./rewards');

test('pre-launch, the rewarded total is null rather than zero', () => {
  // The site hides a null tile but renders a 0 as a real "nothing paid" claim.
  assert.strictEqual(EMPTY.totalRewarded, null);
});

test('the total sums real payouts and ignores simulated ones', async () => {
  const mongod = await MongoMemoryServer.create();
  process.env.MONGODB_URI = mongod.getUri();
  process.env.MONGODB_DB = 'stockb_rewards_test';
  process.env.TOKEN_ADDRESS = '0x5050505050505050505050505050505050505050';
  for (const m of ['./../config', '../db/index', '../db/repository', './rewards']) {
    delete require.cache[require.resolve(m)];
  }
  const config = require('./../config');
  const db = require('../db');
  const repo = require('../db/repository');
  const { fetchRewards } = require('./rewards');

  await db.connect();
  const cycleId = await repo.createCycle({ dryRun: false });
  // Holders are paid the REWARD token, and that is what the ledger records.
  const common = { cycleId, rewardToken: config.rewardTokenAddress, amountRaw: '1' };

  await repo.addAirdrop({ ...common, recipient: '0xa', amountUi: 2.5, signature: `0x${'a'.repeat(64)}`, status: 'ok' });
  await repo.addAirdrop({ ...common, recipient: '0xb', amountUi: 1.5, signature: `0x${'b'.repeat(64)}`, status: 'ok' });
  await repo.addAirdrop({ ...common, recipient: '0xc', amountUi: 99, signature: 'airdrop_ka9f2x', status: 'ok' });
  await repo.addAirdrop({ ...common, recipient: '0xd', amountUi: 50, signature: `0x${'d'.repeat(64)}`, status: 'failed' });

  const out = await fetchRewards();
  assert.strictEqual(out.totalRewarded, 4, 'only the two real, successful payouts count');

  // A holder paid in a stock counts at the NVDA that bought it, not at the
  // stock amount: 0.01 TSLA bought with 3 NVDA adds 3, not 0.01.
  await repo.addAirdrop({ cycleId, rewardToken: '0x322f0929c4625ed5bad873c95208d54e1c003b2d', symbol: 'TSLA', recipient: '0xe', amountRaw: '1', amountUi: 0.01, quoteRaw: '3', quoteUi: 3, signature: `0x${'e'.repeat(64)}`, status: 'ok' });
  const after = await fetchRewards();
  assert.strictEqual(after.totalRewarded, 7, 'NVDA paid as NVDA plus NVDA spent on stocks');

  await db.close();
  await mongod.stop();
});
