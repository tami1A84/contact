// README のスクリーンショットを撮る（docs/screenshots/*.png）。
// 見本の人とリストは架空のもので、リレーは Playwright の routeWebSocket で代わりに立てる（本物のリレーにはつながない）。
// 使い方: CHROMIUM_PATH=/usr/bin/chromium npm run screenshots
import { spawn } from 'node:child_process';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from '@playwright/test';
import { keyFromSeed, signed } from '../tests/support/signing.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const outDir = path.join(root, 'docs', 'screenshots');
const PORT = 4179;
const BASE = `http://localhost:${PORT}`;
const READ = 'read.example.test';

const OWNER = keyFromSeed(0x33);
const PEOPLE = [
  { seed: 0x41, display_name: 'Aki', about: '写真とコーヒー。週末は山にいます。', lud16: 'aki@example.com', website: 'https://example.com' },
  { seed: 0x42, display_name: 'Ben Carter' },
  { seed: 0x43, display_name: 'Chloe' },
  { seed: 0x44, display_name: 'Daniel' },
  { seed: 0x45, display_name: 'Emi' },
  { seed: 0x46, display_name: 'Hana' },
  { seed: 0x47, display_name: 'Kenji' },
  { seed: 0x48, display_name: 'Mika' },
  { seed: 0x49, display_name: 'さくら' },
  { seed: 0x4a, display_name: 'たろう' },
  { seed: 0x50, display_name: 'Alex' },
  { seed: 0x51, display_name: 'Ayumi' },
  { seed: 0x52, display_name: 'Bob' },
  { seed: 0x53, display_name: 'Carlos' },
  { seed: 0x54, display_name: 'Elena' },
  { seed: 0x55, display_name: 'Felix' },
  { seed: 0x56, display_name: 'George' },
  { seed: 0x57, display_name: 'Isaac' },
  { seed: 0x58, display_name: 'Julia' },
  { seed: 0x59, display_name: 'Leo' },
  { seed: 0x5a, display_name: 'Nina' },
  { seed: 0x5b, display_name: 'Olivia' },
  { seed: 0x5c, display_name: 'Ryo' },
  { seed: 0x5d, display_name: 'Sara' },
  { seed: 0x5e, display_name: 'Yuki' },
  { seed: 0x5f, display_name: 'あおい' },
  { seed: 0x60, display_name: 'かえで' },
  { seed: 0x61, display_name: 'まこと' },
].map((person) => ({ ...person, key: keyFromSeed(person.seed) }));
const pk = (name) => PEOPLE.find((person) => person.display_name === name).key.pubkey;

const EVENTS = [
  signed(OWNER.sk, { kind: 10002, tags: [['r', `wss://${READ}`]] }),
  signed(OWNER.sk, { kind: 0, content: JSON.stringify({ name: 'nostr', display_name: 'ナオ', about: 'Nostr の連絡先を作っています。' }) }),
  signed(OWNER.sk, { kind: 3, tags: PEOPLE.map((person) => ['p', person.key.pubkey]) }),
  signed(OWNER.sk, {
    kind: 30000,
    tags: [['d', 'friends'], ['title', '友だち'], ...['Aki', 'Emi', 'さくら'].map((n) => ['p', pk(n)])],
  }),
  signed(OWNER.sk, {
    kind: 30000,
    tags: [['d', 'work'], ['title', '仕事'], ...['Ben Carter', 'Daniel', 'Kenji', 'Mika'].map((n) => ['p', pk(n)])],
  }),
  // 「自分だけ」のリスト（中身は暗号化されているので読まない）
  signed(OWNER.sk, { kind: 30000, tags: [['d', 'family'], ['title', '家族']], content: 'c2VjcmV0P2l2PWFiYw==' }),
  ...PEOPLE.map(({ key, seed, ...profile }) => signed(key.sk, { kind: 0, content: JSON.stringify(profile) })),
];

function matches(filter, event) {
  return (!filter.kinds || filter.kinds.includes(event.kind)) && (!filter.authors || filter.authors.includes(event.pubkey));
}

function relay(ws) {
  ws.onMessage((raw) => {
    const [type, subId, ...filters] = JSON.parse(String(raw));
    if (type !== 'REQ') return;
    for (const event of EVENTS) {
      if (filters.some((filter) => matches(filter, event))) ws.send(JSON.stringify(['EVENT', subId, event]));
    }
    ws.send(JSON.stringify(['EOSE', subId]));
  });
}

async function newPage(browser, { signedIn }) {
  const context = await browser.newContext({
    viewport: { width: 393, height: 852 },
    deviceScaleFactor: 3,
    isMobile: true,
    hasTouch: true,
    serviceWorkers: 'block',
    reducedMotion: 'reduce',
  });
  const page = await context.newPage();
  await page.routeWebSocket(/^wss:\/\//, relay);
  // 「ホーム画面に追加」の案内は閉じた状態で撮る
  await page.addInitScript(() => localStorage.setItem('contacts.home-notice-dismissed', '1'));
  if (signedIn) {
    await page.addInitScript((pubkey) => {
      localStorage.setItem('nosskey_keyinfo', JSON.stringify({ credentialId: '00'.repeat(16), pubkey, salt: '6e6f7374722d70776b' }));
    }, OWNER.pubkey);
  }
  return page;
}

async function shot(page, hash, name, ready) {
  await page.goto(`${BASE}/${hash}`);
  await ready(page);
  await page.waitForTimeout(400);
  await page.screenshot({ path: path.join(outDir, `${name}.png`) });
  console.log(`docs/screenshots/${name}.png`);
}

const server = spawn(process.execPath, ['tests/serve.mjs'], { cwd: root, env: { ...process.env, PORT: String(PORT) }, stdio: 'ignore' });
try {
  await mkdir(outDir, { recursive: true });
  await new Promise((resolve) => setTimeout(resolve, 500));
  const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });

  const welcome = await newPage(browser, { signedIn: false });
  await shot(welcome, '#/welcome', 'welcome', (p) => p.getByRole('heading').first().waitFor());

  const page = await newPage(browser, { signedIn: true });
  await shot(page, '', 'lists', (p) => p.getByRole('link', { name: /仕事/ }).waitFor());
  await shot(page, '#/contacts', 'contacts', (p) => p.getByRole('link', { name: /Aki/ }).waitFor());
  await page.getByRole('link', { name: /Aki/ }).first().click();
  await page.getByText('写真とコーヒー').waitFor();
  await page.waitForTimeout(600);
  await page.screenshot({ path: path.join(outDir, 'card.png') });
  console.log('docs/screenshots/card.png');
  await shot(page, '#/me/keys', 'keys', (p) => p.getByRole('heading').first().waitFor());

  await browser.close();
} finally {
  server.kill();
}
