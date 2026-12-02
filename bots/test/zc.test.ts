import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Keypair } from '@solana/web3.js';
import { accountSize, decodeAccount, discriminator, fieldOffset, sizeOfType } from '../src/chain/zc.ts';
import { USER_ACCOUNT_SIZE, USER_OFFSETS } from '../src/chain/layout.ts';

test('IDL-derived sizes match program/INTERFACE.md (UserAccount 1120, Market 8416, Order 64)', () => {
  assert.equal(accountSize('UserAccount'), USER_ACCOUNT_SIZE);
  assert.equal(accountSize('Market'), 8 + 216 + 64 * 2 * 64);
  assert.equal(sizeOfType('Order'), 64);
  assert.equal(sizeOfType('PerpPosition'), 48);
  assert.equal(sizeOfType('OutcomePosition'), 96);
});

test('IDL-derived UserAccount offsets equal the published memcmp offsets', () => {
  assert.equal(fieldOffset('UserAccount', 'owner'), USER_OFFSETS.owner);
  assert.equal(fieldOffset('UserAccount', 'sub_id'), USER_OFFSETS.subId);
  assert.equal(fieldOffset('UserAccount', 'has_perp'), USER_OFFSETS.hasPerp);
  assert.equal(fieldOffset('UserAccount', 'replay'), USER_OFFSETS.replay);
  assert.equal(fieldOffset('UserAccount', 'collateral_e6'), USER_OFFSETS.collateral);
  assert.equal(fieldOffset('UserAccount', 'locked_e6'), USER_OFFSETS.locked);
  assert.equal(fieldOffset('UserAccount', 'roll_max_premium_e6'), USER_OFFSETS.rollMaxPremium);
  assert.equal(fieldOffset('UserAccount', 'perps'), USER_OFFSETS.perps);
  assert.equal(fieldOffset('UserAccount', 'legs'), USER_OFFSETS.legs);
});

test('Market decode round-trip: header fields and book orders at IDL offsets', () => {
  const d = Buffer.alloc(accountSize('Market'));
  discriminator('Market').copy(d, 0);
  d.writeBigUInt64LE(69_000_000n, fieldOffset('Market', 'strike_e6'));
  d.writeBigInt64LE(1_796_284_800n, fieldOffset('Market', 'expiry_ts'));
  d.writeUInt32LE(3, fieldOffset('Market', 'holders'));
  d.writeUInt16LE(1, fieldOffset('Market', 'bid_count'));
  d.writeUInt8(2, fieldOffset('Market', 'side'));
  d.writeUInt8(2, fieldOffset('Market', 'status'));
  const user = Keypair.generate().publicKey;
  const bids = fieldOffset('Market', 'bids');
  user.toBuffer().copy(d, bids);
  d.writeBigUInt64LE(42n, bids + 32);
  d.writeBigUInt64LE(7n, bids + 40);
  d.writeBigUInt64LE(37n, bids + 48);
  d.writeBigUInt64LE(50n, bids + 56);
  const m = decodeAccount<Record<string, unknown>>('Market', d);
  assert.equal(m.strike_e6, 69_000_000n);
  assert.equal(m.expiry_ts, 1_796_284_800n);
  assert.equal(m.holders, 3);
  assert.equal(m.side, 2);
  assert.equal(m.status, 2);
  const o = (m.bids as Array<Record<string, unknown>>)[0]!;
  assert.ok((o.user as typeof user).equals(user));
  assert.equal(o.order_id, 42n);
  assert.equal(o.client_order_id, 7n);
  assert.equal(o.price_ticks, 37n);
  assert.equal(o.qty_lots, 50n);
  assert.throws(() => decodeAccount('UserAccount', d), /discriminator/);
});
