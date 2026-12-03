import { test } from 'node:test';
import assert from 'node:assert/strict';
import { fallbackOn429 } from '../src/lib/cluster.ts';

test('a read refused with 429 by the public RPC is sent once to the send RPC; other answers pass through', async () => {
  const calls: string[] = [];
  const fake = (async (input: unknown) => {
    const u = String(input);
    calls.push(u);
    return new Response('{}', { status: u.includes('public') && calls.length === 1 ? 429 : 200 });
  }) as typeof fetch;
  let n = 0;
  const seen: Array<string | undefined> = [];
  const f = fallbackOn429('https://send.example/?key=x', (m) => (n++, seen.push(m)), fake);
  assert.equal((await f('https://public.example', { method: 'POST', body: '{"jsonrpc":"2.0","id":1,"method":"getProgramAccounts","params":[]}' })).status, 200);
  assert.deepEqual(seen, ['getProgramAccounts'], 'the method is passed on (credits: getProgramAccounts 10)');
  assert.deepEqual(calls, ['https://public.example', 'https://send.example/?key=x']);
  assert.equal(n, 1);
  assert.equal((await f('https://public.example', { method: 'POST', body: '{}' })).status, 200);
  assert.equal(calls.length, 3, 'no fallback without a 429');
  assert.equal(n, 1);
});

test('cut (a): program scans and history never fall back; critical (price feed / Config) reads do under a generous cap; others under a small cap', async () => {
  const { fallbackOn429, fallbackKind } = await import('../src/lib/cluster.ts');
  const policy = { critical: ['FEED1', 'CONFIG1'], capPerMin: 2, criticalCapPerMin: 3 };
  const used = { normal: 0, critical: 0 };
  assert.equal(fallbackKind('getProgramAccounts', '{"params":["FEED1"]}', policy, used), null);
  assert.equal(fallbackKind('getSignaturesForAddress', '{}', policy, used), null);
  assert.equal(fallbackKind('getAccountInfo', '{"params":["FEED1"]}', policy, used), 'critical');
  assert.equal(fallbackKind('getMultipleAccounts', '{"params":[["X","Y"]]}', policy, used), 'normal');
  let t = 0;
  const calls: string[] = [];
  const fake = (async (input: unknown) => (calls.push(String(input)), new Response('{}', { status: String(input).includes('public') ? 429 : 200 }))) as typeof fetch;
  const f = fallbackOn429('https://send', () => {}, fake, policy, () => t);
  const read = (method: string, acct: string) => f('https://public', { method: 'POST', body: JSON.stringify({ method, params: [acct] }) });
  const st = async (method: string, acct: string) => (await read(method, acct)).status;
  assert.deepEqual([await st('getAccountInfo', 'X'), await st('getAccountInfo', 'X'), await st('getAccountInfo', 'X')], [200, 200, 429], 'normal cap 2/min');
  assert.deepEqual([await st('getAccountInfo', 'FEED1'), await st('getAccountInfo', 'FEED1'), await st('getAccountInfo', 'FEED1'), await st('getAccountInfo', 'FEED1')], [200, 200, 200, 429], 'critical cap 3/min');
  assert.equal(await st('getProgramAccounts', 'FEED1'), 429, 'scans never');
  t = 60_000; // next minute
  assert.equal(await st('getAccountInfo', 'X'), 200, 'cap resets each minute');
});
