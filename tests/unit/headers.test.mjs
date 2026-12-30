import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';

const { headers } = JSON.parse(await readFile(new URL('../../vercel.json', import.meta.url), 'utf8'));
const PAGE = headers[0].headers.find((header) => header.key === 'Content-Security-Policy').value;
const directives = (csp) => Object.fromEntries(csp.split(';').map((part) => part.trim().split(/\s+/)).map(([name, ...values]) => [name, values]));

test('ヘッダー：スクリプトは自分のものだけ。リレー・写真・動画・送り先・選んだファイルは、いままでどおり使える', () => {
  const csp = directives(PAGE);
  assert.deepEqual(csp['script-src'], ["'self'"]);
  assert.deepEqual(csp['frame-ancestors'], ["'none'"]);
  for (const [name, value] of [['connect-src', 'wss:'], ['connect-src', 'https:'], ['img-src', 'https:'], ['img-src', 'blob:'], ['img-src', 'data:'], ['media-src', 'https:'], ['media-src', 'blob:'], ['style-src', "'unsafe-inline'"]]) {
    assert.ok(csp[name].includes(value), `${name} ${value}`);
  }
});

test('ヘッダー：index.html に、その場に書いたスクリプトがない（CSP で動かなくなるため）', async () => {
  const html = await readFile(new URL('../../index.html', import.meta.url), 'utf8');
  for (const [tag] of html.matchAll(/<script[^>]*>/g)) assert.match(tag, / src="/);
  assert.doesNotMatch(html, /\son[a-z]+="/);
});
