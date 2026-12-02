import { test } from 'node:test';
import assert from 'node:assert/strict';
import { GENESIS, classifyGenesis } from '../src/lib/cluster.ts';
import { clampSigma, shouldPost } from '../src/vol/estimate.ts';

test('cluster guard refuses mainnet and testnet, allows devnet and localhost', () => {
  assert.equal(classifyGenesis(GENESIS.mainnet, 'https://api.mainnet-beta.solana.com'), 'forbidden');
  assert.equal(classifyGenesis(GENESIS.mainnet, 'http://localhost:8899'), 'forbidden', 'a mainnet fork on localhost is still refused');
  assert.equal(classifyGenesis(GENESIS.testnet, 'https://api.testnet.solana.com'), 'forbidden');
  assert.equal(classifyGenesis(GENESIS.devnet, 'https://devnet.helius-rpc.com/?api-key=x'), 'devnet');
  assert.equal(classifyGenesis('LocalGenesis111', 'http://127.0.0.1:8899'), 'localnet');
  assert.equal(classifyGenesis('UnknownGenesis111', 'https://rpc.example.com'), 'forbidden');
});

test('vol updater posts on first run, on ≥2% moves, or when stale; σ is clamped', () => {
  assert.equal(shouldPost(null, 0.7, null, 0), true);
  assert.equal(shouldPost(0.7, 0.71, 0, 60), false);
  assert.equal(shouldPost(0.7, 0.72, 0, 60), true);
  assert.equal(shouldPost(0.7, 0.7, 0, 6 * 3600), true);
  assert.equal(clampSigma(0.01), 0.2);
  assert.equal(clampSigma(9), 3);
  assert.equal(clampSigma(0.65), 0.65);
});
