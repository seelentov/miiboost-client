import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Api, ApiError, versionLess } from './api.ts';

test('falls back to the next domain and remembers it', async () => {
  const seen: string[] = [];
  const fake = (async (url: string, init: RequestInit) => {
    seen.push(url);
    if (url.startsWith('https://a')) throw new TypeError('network');
    assert.equal(new Headers(init.headers).get('Authorization'), 'Bearer T');
    return new Response(JSON.stringify({ user_id: 'u1' }), { status: 200 });
  }) as unknown as typeof fetch;
  const api = new Api({ baseUrls: ['https://a', 'https://b'], fetch: fake });
  api.token = 'T';
  assert.equal((await api.me()).user_id, 'u1');
  await api.me();
  assert.deepEqual(seen, ['https://a/api/chat/me', 'https://b/api/chat/me', 'https://b/api/chat/me']);
});

test('server errors carry the Russian message', async () => {
  const fake = (async () => new Response(JSON.stringify({ error: 'Неверный ключ' }), { status: 401 })) as unknown as typeof fetch;
  const api = new Api({ baseUrls: ['https://a'], fetch: fake });
  await assert.rejects(api.login('dev-12345678', 'android', 'key', { key: 'x' }), (e: ApiError) => e.status === 401 && e.message === 'Неверный ключ');
  const down = (async () => { throw new TypeError('x'); }) as unknown as typeof fetch;
  await assert.rejects(new Api({ baseUrls: ['https://a'], fetch: down }).me(), (e: ApiError) => e.status === 0);
});

test('versionLess', () => {
  assert.ok(versionLess('1.2.9', '1.2.10'));
  assert.ok(!versionLess('1.3.0', '1.2.10'));
  assert.ok(!versionLess('1.0', '1.0.0'));
});
