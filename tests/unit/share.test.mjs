// マイカードの「共有」（app/share.js）：共有シートに渡す、使えないときはコピー、やめたときは何もしない。
// 渡すのは、追加のリンク（https://…/#/add/<Nostr ID>）。共有もコピーも、ここではモックだけを使う（ブラウザの共有シートや、本物のクリップボードには触らない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { shareOrCopy } from '../../app/share.js';

const LINK = 'https://www.ncontacts.xyz/#/add/npub1mockmockmockmockmockmockmockmockmockmockmockmockmockmockmockabc';

test('共有シートが使えるときは、リンクを url で渡し、「shared」を返す。コピーはしない', async () => {
  const shared = [];
  let copies = 0;
  const result = await shareOrCopy(LINK, {
    share: async (data) => {
      shared.push(data);
    },
    copy: async () => {
      copies += 1;
    },
  });
  assert.equal(result, 'shared');
  assert.deepEqual(shared, [{ url: LINK }]);
  assert.equal(copies, 0);
});

test('共有シートをやめたとき（AbortError）は、何もしない。コピーもしない（「cancelled」）', async () => {
  let copies = 0;
  const result = await shareOrCopy(LINK, {
    share: async () => {
      throw new DOMException('Share canceled', 'AbortError');
    },
    copy: async () => {
      copies += 1;
    },
  });
  assert.equal(result, 'cancelled');
  assert.equal(copies, 0);
});

test('共有できなかったとき（許可がない、など）は、コピーに回し、「copied」を返す', async () => {
  const copied = [];
  const result = await shareOrCopy(LINK, {
    share: async () => {
      throw new DOMException('not allowed', 'NotAllowedError');
    },
    copy: async (text) => {
      copied.push(text);
    },
  });
  assert.equal(result, 'copied');
  assert.deepEqual(copied, [LINK]);
});

test('共有の仕組みがない環境では、リンクをコピーして「copied」を返す', async () => {
  const copied = [];
  const result = await shareOrCopy(LINK, {
    share: null,
    copy: async (text) => {
      copied.push(text);
    },
  });
  assert.equal(result, 'copied');
  assert.deepEqual(copied, [LINK]);
});

test('コピーできないとき（共有の仕組みもない）は「failed」を返し、例外を外に出さない', async () => {
  const result = await shareOrCopy(LINK, {
    share: null,
    copy: async () => {
      throw new DOMException('denied', 'NotAllowedError');
    },
  });
  assert.equal(result, 'failed');
});

test('共有が失敗して、コピーもできないときも「failed」を返す', async () => {
  const result = await shareOrCopy(LINK, {
    share: async () => {
      throw new Error('share broke');
    },
    copy: async () => {
      throw new Error('clipboard broke');
    },
  });
  assert.equal(result, 'failed');
});
