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
