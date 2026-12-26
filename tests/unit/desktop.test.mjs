// パソコンの画面（foundation.desktop）：キーの割り当てと、スタイルが iPhone に当たらないこと。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DESKTOP, THREE, TWO, deskMode } from '../../app/panes.js';
import { actionFor, nextIndex } from '../../app/shortcuts.js';

const key = (name, more = {}) => ({ key: name, ...more });

test('キー：↑↓・Esc・/・n だけに応える', () => {
  assert.equal(actionFor(key('ArrowDown')), 'next');
  assert.equal(actionFor(key('ArrowUp')), 'prev');
  assert.equal(actionFor(key('Escape')), 'back');
  assert.equal(actionFor(key('/')), 'search');
  assert.equal(actionFor(key('n')), 'create');
  for (const other of ['Enter', ' ', 'j', 'k', 'N', 'PageDown', 'Tab']) assert.equal(actionFor(key(other)), null);
});

test('キー：組み合わせ・変換の途中・シートの後ろ・入力中は、取らない', () => {
  for (const more of [{ ctrlKey: true }, { metaKey: true }, { altKey: true }, { isComposing: true }, { defaultPrevented: true }]) assert.equal(actionFor(key('n', more)), null);
  assert.equal(actionFor(key('Escape'), { dialog: true }), null);
  assert.equal(actionFor(key('n'), { typing: true }), null);
  assert.equal(actionFor(key('Escape'), { typing: true }), 'leave');
});

test('行を選ぶ：見えている最初の行から始め、端で止まる', () => {
  assert.equal(nextIndex(0, -1, 1), -1);
  assert.equal(nextIndex(5, -1, 1, 2), 2);
  assert.equal(nextIndex(5, -1, 1, -1), 0);
  assert.equal(nextIndex(5, 4, 1), 4);
  assert.equal(nextIndex(5, 0, -1), 0);
});

test('列の数：マウスの画面でなければ、いつも1枚', () => {
  assert.equal(deskMode(), 'one');
  globalThis.window = { matchMedia: () => ({ matches: false }) };
  assert.equal(deskMode(), 'one');
  delete globalThis.window;
  assert.ok(TWO.startsWith(DESKTOP) && THREE.startsWith(DESKTOP));
});

test('CSS：パソコンのスタイルは、マウスの画面にだけ読み、色と余白を変数で書く', async () => {
  const read = async (path) => (await readFile(new URL(`../../${path}`, import.meta.url), 'utf8')).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok((await read('index.html')).includes(`href="./app/desktop.css" media="${DESKTOP}"`));
  assert.equal(/:hover|\.pane|data-desk/.test(await read('app/app.css')), false);
  const css = await read('app/desktop.css');
  assert.equal(/#[0-9a-fA-F]{3,8}\b|\b(rgb|hsl)a?\(/.test(css), false);
  const pixels = [...css.matchAll(/(\d*\.?\d+)px\b/g)].map((match) => match[1]);
  assert.deepEqual(pixels.filter((value) => !['0.5', '1', '2'].includes(value)), []);
});
