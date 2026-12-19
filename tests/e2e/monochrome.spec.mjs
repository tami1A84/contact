// 色は白と黒だけ（オーナーの指示）。索引で見出しへ飛べる。
import { expect, test } from '@playwright/test';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x33);
const NAMES = [
  'Aki', 'Alice', 'Ben', 'Bob', 'Carol', 'Chris', 'Dan', 'Eve', 'Fay', 'Gus', 'Hana', 'Ivy',
  'Jun', 'Ken', 'Leo', 'Mia', 'Nao', 'Oto', 'Pia', 'Quin', 'Rin', 'Sora', 'Taro', 'Yui', 'Zed',
  'あおい', 'かな', 'さくら', 'たけし', 'わたる',
];
const PEOPLE = NAMES.map((name, i) => ({ name, key: keyFromSeed(0x60 + i) }));
const EVENTS = [
  signed(OWNER.sk, { kind: 10002, tags: [['r', 'wss://read.example.test']] }),
  signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: '自分' }) }),
  signed(OWNER.sk, { kind: 3, tags: PEOPLE.map((p) => ['p', p.key.pubkey]) }),
  ...PEOPLE.map((p) => signed(p.key.sk, { kind: 0, content: JSON.stringify({ display_name: p.name }) })),
];

function matches(filter, event) {
  return (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey));
}

async function openContacts(page) {
  await page.routeWebSocket(/^wss:\/\//, (ws) => {
    ws.onMessage((raw) => {
      const [type, subId, ...filters] = JSON.parse(String(raw));
      if (type !== 'REQ') return;
      for (const event of EVENTS) {
        if (filters.some((f) => matches(f, event))) ws.send(JSON.stringify(['EVENT', subId, event]));
      }
      ws.send(JSON.stringify(['EOSE', subId]));
    });
  });
  await page.addInitScript((key) => {
    localStorage.setItem('nosskey_keyinfo', JSON.stringify({ credentialId: '00'.repeat(16), pubkey: key, salt: '6e6f7374722d70776b' }));
  }, OWNER.pubkey);
  await page.goto('/');
  await page.getByRole('link', { name: /すべての連絡先/ }).click();
  await expect(page.getByRole('navigation', { name: '索引' })).toBeVisible();
}

// rgb(a) の値が灰色か。元からある灰色はわずかに青み（差 8 まで）があるので、それは許す
function isGray(color) {
  const m = color.match(/rgba?\(([^)]+)\)/);
  if (!m) return true;
  const [r, g, b] = m[1].split(',').map((v) => Number.parseFloat(v));
  return Math.max(r, g, b) - Math.min(r, g, b) <= 8;
}

test('索引の文字を押すと、その見出しへ飛ぶ', async ({ page }) => {
  await openContacts(page);
  const index = page.getByRole('navigation', { name: '索引' });
  await expect(index.getByRole('button')).toHaveText(['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O', 'P', 'Q', 'R', 'S', 'T', 'Y', 'Z', 'あ', 'か', 'さ', 'た', 'わ']);
  const box = await index.getByRole('button', { name: 'たへ移動' }).boundingBox();
  expect(box.width).toBeGreaterThanOrEqual(44);
  await index.getByRole('button', { name: 'たへ移動' }).click();
  await expect(page.getByRole('link', { name: 'たけし' })).toBeInViewport();
  await expect(page.getByRole('link', { name: 'Aki' })).not.toBeInViewport();
});

test('色は白・黒・灰色だけ（索引、検索の縁、アバター、ボタン）', async ({ page }) => {
  await openContacts(page);
  await page.getByRole('searchbox', { name: '連絡先を検索' }).focus();
  const colors = await page.evaluate(() => {
    const out = [];
    for (const node of document.querySelectorAll('body, body *')) {
      const s = getComputedStyle(node);
      out.push(s.color, s.backgroundColor, s.borderTopColor);
      if (s.outlineStyle !== 'none') out.push(s.outlineColor);
    }
    const root = getComputedStyle(document.documentElement);
    for (const name of ['--tint', '--destructive', '--verified', '--zap', '--focus-ring']) out.push(root.getPropertyValue(name).trim());
    return out;
  });
  const toRgb = (c) => (c.startsWith('#') ? `rgb(${[1, 3, 5].map((i) => parseInt(c.slice(i, i + 2), 16)).join(',')})` : c);
  expect(colors.map(toRgb).filter((c) => !isGray(c))).toEqual([]);
});
