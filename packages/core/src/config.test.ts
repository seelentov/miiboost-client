import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { deflate } from 'pako';
import { ConfigError, configPrivateKey, decodeVpnLink, normalizeConfig, vipKeyHash } from './config.ts';

const key = 'kD0X3YHpvTq7cJ2s7r1o0Y5n0lQx1o9k2bT7tU3VXGc=';
const conf = `[Interface]\nPrivateKey = ${key}\nAddress = 10.8.0.9/32\nJc = 5\n\n[Peer]\nPublicKey = abc\nEndpoint = example.com:443\nAllowedIPs = 0.0.0.0/0\n`;

function makeLink(c: string): string {
  const json = JSON.stringify({
    containers: [{ container: 'amnezia-awg', awg: { last_config: JSON.stringify({ config: c, client_priv_key: key }) } }],
  });
  const z = deflate(new TextEncoder().encode(json));
  const buf = new Uint8Array(4 + z.length);
  new DataView(buf.buffer).setUint32(0, json.length);
  buf.set(z, 4);
  return 'vpn://' + Buffer.from(buf).toString('base64url');
}

test('conf private key', () => {
  assert.equal(configPrivateKey(conf), key);
  assert.equal(configPrivateKey(conf.replace(/\n/g, '\r\n')), key);
  for (const bad of ['', 'hello', conf.replace('[Peer]', ''), conf.replace(/Endpoint.*\n/, ''), conf.replace(key, 'short=')]) {
    assert.throws(() => configPrivateKey(bad), ConfigError);
  }
});

test('vpn:// link', () => {
  const link = makeLink(conf);
  assert.equal(decodeVpnLink(link), conf);
  assert.equal(normalizeConfig('  ' + link + '\n'), conf);
  assert.equal(normalizeConfig(conf), conf.trim());
  assert.throws(() => decodeVpnLink('vpn://notbase64!!'), ConfigError);
  assert.throws(() => decodeVpnLink(link.slice(0, 40)), ConfigError);
  assert.throws(() => decodeVpnLink(makeLink('garbage')), ConfigError);
});

test('vip key hash matches the server (sha256 hex of the key string)', async () => {
  const h = await vipKeyHash(conf, async (s) => createHash('sha256').update(s).digest('hex'));
  assert.equal(h, createHash('sha256').update(key).digest('hex'));
});

test('userMessage shows our own errors and hides native ones', async () => {
  const { userMessage, ConfigError, ApiError } = { ...(await import('./config.ts')), ...(await import('./api.ts')) };
  assert.equal(userMessage(new ConfigError('нет'), 'fb'), 'нет');
  assert.equal(userMessage(new ApiError(0, 'нет связи'), 'fb'), 'нет связи');
  assert.equal(userMessage(new Error("Call to function 'FileSystemFile.text' has been rejected"), 'fb'), 'fb');
  assert.equal(userMessage('boom', 'fb'), 'fb');
});

test('siteKeyFrom accepts a copied site key and nothing else', async () => {
  const { siteKeyFrom } = await import('./config.ts');
  const jwt = 'eyJhbGciOiJIUzI1NiJ9.eyJkYXRhIjp7fX0.sig_-0';
  assert.equal(siteKeyFrom(`  ${jwt}\n`), jwt);
  assert.equal(siteKeyFrom(`Bearer ${jwt}`), jwt);
  assert.equal(siteKeyFrom(jwt.slice(0, 20) + '\n' + jwt.slice(20)), jwt);
  for (const bad of ['', 'hello', 'vpn://abc', 'eyJabc', 'eyJa.b', 'https://miiboost.ru/chat']) assert.equal(siteKeyFrom(bad), '');
});

test('siteFrom takes the host out of what people paste', async () => {
  const { siteFrom } = await import('./config.ts');
  assert.equal(siteFrom('https://www.Gosuslugi.ru/path?x=1'), 'gosuslugi.ru');
  assert.equal(siteFrom('  vk.com:443 '), 'vk.com');
  assert.equal(siteFrom('online.sberbank.ru.'), 'online.sberbank.ru');
  assert.equal(siteFrom('госуслуги.рф'), 'госуслуги.рф');
  assert.equal(siteFrom(' 203.0.113.5 '), '203.0.113.5');
  assert.equal(siteFrom('203.0.113.0/24'), '203.0.113.0/24');
  assert.equal(siteFrom('203.0.113.5/32'), '203.0.113.5');
  for (const bad of ['', 'hello', 'localhost', 'http://', 'a b.com x', '-bad.com', '256.1.1.1', '1.2.3.4/7', '1.2.3.4/33', '1.2.3']) assert.equal(siteFrom(bad), '', bad);
});
