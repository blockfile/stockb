'use strict';
const test = require('node:test');
const assert = require('node:assert');
process.env.DRY_RUN = 'true';

const { buildPoolKey, poolIdOf, isZeroForOne, NATIVE } = require('./pool');

// The token addresses below are placeholders. poolIdOf was checked against two
// live pons v2 pools on chain (2026-08-14 and 2026-08-29: one quoted in native
// ETH, one in the AMD Robinhood Token, cross-checked against
// StateView.getSlot0 and DexScreener's pair address). The expected ids here
// come from that verified derivation, so any change to the encoding fails them.
const ETH_LAUNCH = '0xe0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0e0';
const HOOK = '0xE5e702641Ea86F4ae6cC3cDaeD2B886f976Be044';
const ETH_LAUNCH_POOL_ID = '0x3312cd81c25b9a4dcd72db78b2d2f62aba108c7dd8d343ea8f257c7da2527491';

// An ERC-20-QUOTED pons v2 pool — the shape every launch in THIS project has,
// since STOCKB is quoted in NVDA and not in native ETH. Worth its own fixture
// because with two real addresses the currency ordering is decided by
// comparing them, whereas address(0) always sorts first.
const ERC20_LAUNCH = '0x5050505050505050505050505050505050505050';
const AMD = '0x86923f96303D656E4aa86D9d42D1e57ad2023fdC';
const ERC20_LAUNCH_POOL_ID = '0x891a601be052879a8fc23f668af770eef3e2f283c8190d53ced73e6d081ec656';

test('sorts native ETH into currency0', () => {
  const key = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(key.currency0, NATIVE);
  assert.strictEqual(key.currency1.toLowerCase(), ETH_LAUNCH.toLowerCase());
});

test('derives a native-ETH-quoted launch\'s poolId', () => {
  const key = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(poolIdOf(key), ETH_LAUNCH_POOL_ID);
});

test('sorting is independent of argument order', () => {
  const a = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 200, hooks: HOOK });
  const b = buildPoolKey({ token: NATIVE, quoteToken: ETH_LAUNCH, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(poolIdOf(a), poolIdOf(b));
});

test('zeroForOne is true when spending currency0', () => {
  const key = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(isZeroForOne(key, NATIVE), true);   // ETH -> token
  assert.strictEqual(isZeroForOne(key, ETH_LAUNCH), false);  // token -> ETH
});

test('a different tickSpacing is a different pool', () => {
  const a = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 200, hooks: HOOK });
  const b = buildPoolKey({ token: ETH_LAUNCH, quoteToken: NATIVE, fee: 0, tickSpacing: 60, hooks: HOOK });
  assert.notStrictEqual(poolIdOf(a), poolIdOf(b));
});

test('derives the poolId of an ERC-20-quoted launch (token/AMD)', () => {
  const key = buildPoolKey({ token: ERC20_LAUNCH, quoteToken: AMD, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(poolIdOf(key), ERC20_LAUNCH_POOL_ID);
});

test('with two real addresses, the lower one sorts into currency0', () => {
  const key = buildPoolKey({ token: ERC20_LAUNCH, quoteToken: AMD, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(key.currency0.toLowerCase(), ERC20_LAUNCH.toLowerCase(), '0x5050… < 0x8692…');
  assert.strictEqual(key.currency1.toLowerCase(), AMD.toLowerCase());
});

test('an ERC-20-quoted pool sorts the same whichever side is named first', () => {
  const a = buildPoolKey({ token: ERC20_LAUNCH, quoteToken: AMD, fee: 0, tickSpacing: 200, hooks: HOOK });
  const b = buildPoolKey({ token: AMD, quoteToken: ERC20_LAUNCH, fee: 0, tickSpacing: 200, hooks: HOOK });
  assert.strictEqual(poolIdOf(a), poolIdOf(b));
});
