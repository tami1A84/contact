import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import {
  FALLBACK_RELAY,
  INDEXER_RELAY,
  INDEXER_RELAYS,
  fetchRelayList,
  isValidRelayListEvent,
  latestRelayList,
  normalizeRelayUrl,
  ownReadUrls,
  parseRelayTags,
  relaysFor,
} from '../../app/relay-list.js';
import { retireLines } from '../../app/sockets.js';

// 検証（app/relay-list.js とその中の vendor）とは別の実装（@noble の本体）で署名を作る
const AUTHOR_SK = randomBytes(32);
const AUTHOR = bytesToHex(schnorr.getPublicKey(AUTHOR_SK));
const OTHER = bytesToHex(schnorr.getPublicKey(randomBytes(32)));

function signed({ sk = AUTHOR_SK, kind = 10002, created_at = 1700000000, tags = [], content = '' } = {}) {
  const pubkey = bytesToHex(schnorr.getPublicKey(sk));
  const serialized = JSON.stringify([0, pubkey, created_at, kind, tags, content]);
  const id = bytesToHex(sha256(new TextEncoder().encode(serialized)));
  const sig = bytesToHex(schnorr.sign(hexToBytes(id), sk));
  return { id, pubkey, created_at, kind, tags, content, sig };
}

// 接続の代わり。送ったものを残し、届いたものを手で流す
class FakeSocket {
  static last = null;
  static all = [];
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.last = this;
    FakeSocket.all.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.({});
  }
  receive(message) {
    this.onmessage?.({ data: typeof message === 'string' ? message : JSON.stringify(message) });
  }
  fail() {
    this.onerror?.({});
    this.onclose?.({});
  }
}

// 読みの接続は、続けて使うために少し残る。次のテストには残さない
afterEach(() => retireLines(FakeSocket));

// 調べ先を1つにした読み（接続ごとの動きを見るテストで使う）
const ONE = { relays: [INDEXER_RELAY], WebSocketImpl: FakeSocket };

// 5か所の調べ先に、それぞれの返事をさせる。answers は、ホスト名 → 返すイベント（null は返事をしない）。書いていない先は、空で返事をする
function answering(answers) {
  return class extends FakeSocket {
    constructor(url) {
      super(url);
      setTimeout(() => this.open(), 0);
    }
    send(text) {
      super.send(text);
      const [type, subId] = JSON.parse(text);
      const events = answers[new URL(this.url).hostname];
      if (type !== 'REQ' || events === null) return;
      for (const event of events ?? []) this.receive(['EVENT', subId, event]);
      this.receive(['EOSE', subId]);
    }
  };
}

test('問い合わせ先は、ほかの7つのアプリと同じ5か所。読み・書きから外すのは directory.yabu.me', () => {
  assert.equal(INDEXER_RELAY, 'wss://directory.yabu.me');
  assert.deepEqual(INDEXER_RELAYS, [
    'wss://directory.yabu.me',
    'wss://yabu.me',
    'wss://purplepag.es',
    'wss://user.kindpag.es',
    'wss://indexer.coracle.social',
  ]);
});

test('fetchRelayList: directory.yabu.me が返事をしなくても、ほかの調べ先の一覧を使い、時間切れまで待たない', async () => {
  FakeSocket.all = [];
  const ev = signed({ tags: [['r', 'wss://a.example.com']] });
  const Socket = answering({ 'directory.yabu.me': null, 'purplepag.es': [ev] });
  const start = Date.now();
  const list = await fetchRelayList(AUTHOR, { WebSocketImpl: Socket });
  assert.deepEqual(list?.write, ['wss://a.example.com/']);
  assert.ok(Date.now() - start < 1000, `${Date.now() - start}ms`);
  retireLines(Socket); // 読みが残っていなければ、ここで閉じる
  assert.ok(FakeSocket.all.every((socket) => socket.closed), '返事のない読みも、残さない');
  assert.ok(FakeSocket.all.every((socket) => socket.sent.every(([type]) => type === 'REQ' || type === 'CLOSE')), '調べ先には何も書かない');
});

test('fetchRelayList: directory.yabu.me と yabu.me につながらなくても、ほかの調べ先の一覧を使う', async () => {
  const ev = signed({ tags: [['r', 'wss://a.example.com']] });
  const Base = answering({ 'user.kindpag.es': [ev] });
  class Socket extends Base {
    open() {
      if (this.url.includes('yabu.me')) this.fail();
      else super.open();
    }
  }
  assert.deepEqual((await fetchRelayList(AUTHOR, { WebSocketImpl: Socket }))?.write, ['wss://a.example.com/']);
});

test('fetchRelayList: 調べ先ごとに版が違えば、いちばん新しいものを使う', async () => {
  const at = (created_at, url) => signed({ created_at, tags: [['r', url]] });
  const Socket = answering({
    'directory.yabu.me': [at(100, 'wss://old.example.com')],
    'yabu.me': [at(200, 'wss://older.example.com')],
    'indexer.coracle.social': [at(300, 'wss://new.example.com')],
  });
  assert.deepEqual(await fetchRelayList(AUTHOR, { WebSocketImpl: Socket }), {
    createdAt: 300,
    read: ['wss://new.example.com/'],
    write: ['wss://new.example.com/'],
  });
});

test('書く前の読み（careful）は、古い一覧が先に届いても、遅れて届く新しい一覧を待つ', async () => {
  const older = signed({ created_at: 100, tags: [['r', 'wss://old.example.com']] });
  const newer = signed({ created_at: 200, tags: [['r', 'wss://new.example.com']] });
  const Base = answering({ 'yabu.me': [older], 'directory.yabu.me': [newer], 'purplepag.es': null });
  class Socket extends Base {
    send(text) {
      if (this.url.includes('directory')) setTimeout(() => super.send(text), 700);
      else super.send(text);
    }
  }
  assert.deepEqual((await relaysFor(AUTHOR, { WebSocketImpl: Socket })).write, ['wss://old.example.com/']);
  assert.deepEqual((await relaysFor(AUTHOR, { careful: true, WebSocketImpl: Socket })).write, ['wss://new.example.com/']);
});

test('normalizeRelayUrl: wss:// の URL だけを通す', () => {
  assert.equal(normalizeRelayUrl('wss://relay.example.com'), 'wss://relay.example.com/');
  for (const bad of [
    'ws://relay.example.com',
    'https://relay.example.com',
    'wss://user:pw@relay.example.com',
    'javascript:alert(1)',
    'wss://',
    'not a url',
    42,
    null,
  ]) {
    assert.equal(normalizeRelayUrl(bad), null, String(bad));
  }
});

test('parseRelayTags: 読み・書きの印、印のないものは両方、重複はまとめ、不正なものは捨てる', () => {
  const tags = [
    ['r', 'wss://a.example.com', 'read'],
    ['r', 'wss://b.example.com', 'write'],
    ['r', 'wss://c.example.com'],
    ['r', 'wss://c.example.com/'],
    ['r', 'wss://d.example.com', ''],
    ['r', 'wss://e.example.com', 'bogus'],
    ['r', 'ws://f.example.com'],
    ['p', 'wss://g.example.com'],
    'r',
  ];
  assert.deepEqual(parseRelayTags(tags), {
    read: ['wss://a.example.com/', 'wss://c.example.com/', 'wss://d.example.com/'],
    write: ['wss://b.example.com/', 'wss://c.example.com/', 'wss://d.example.com/'],
  });
});

test('parseRelayTags: 読みも書きも20本まで', () => {
  const tags = Array.from({ length: 30 }, (_, i) => ['r', `wss://relay${i}.example.com`]);
  const { read, write } = parseRelayTags(tags);
  assert.equal(read.length, 20);
  assert.equal(write.length, 20);
});

test('isValidRelayListEvent: id と署名が合うものだけ通す', () => {
  const ev = signed({ tags: [['r', 'wss://a.example.com']] });
  assert.equal(isValidRelayListEvent(ev, AUTHOR), true);
  assert.equal(isValidRelayListEvent({ ...ev, tags: [['r', 'wss://evil.example.com']] }, AUTHOR), false, '中身を書き換えた');
  assert.equal(isValidRelayListEvent({ ...ev, created_at: ev.created_at + 1 }, AUTHOR), false, '時刻を書き換えた');
  const sig = ev.sig.slice(0, -1) + (ev.sig.endsWith('0') ? '1' : '0');
  assert.equal(isValidRelayListEvent({ ...ev, sig }, AUTHOR), false, '署名が1文字違う');
  assert.equal(isValidRelayListEvent({ ...ev, sig: '00'.repeat(64) }, AUTHOR), false, '空の署名');
  assert.equal(isValidRelayListEvent({ ...ev, sig: 'zz' }, AUTHOR), false, '形が違う');
});

test('isValidRelayListEvent: 作者・種類が違うもの、公開鍵の形が違うものは通さない', () => {
  const ev = signed({ tags: [['r', 'wss://a.example.com']] });
  assert.equal(isValidRelayListEvent(ev, OTHER), false, '問い合わせた人と作者が違う');
  const note = signed({ kind: 1 });
  assert.equal(isValidRelayListEvent(note, note.pubkey), false, 'kind:1 は関係リストではない');
  assert.equal(isValidRelayListEvent(null, AUTHOR), false);
  assert.equal(isValidRelayListEvent(ev, 'not-a-pubkey'), false);
});

test('latestRelayList: 署名の正しいものの中で最新。同じ時刻なら id の小さい方', () => {
  const older = signed({ created_at: 100, tags: [['r', 'wss://old.example.com', 'read']] });
  const newer = signed({ created_at: 200, tags: [['r', 'wss://new.example.com', 'write']] });
  const forged = { ...signed({ created_at: 300, tags: [['r', 'wss://forged.example.com']] }), sig: '11'.repeat(64) };
  assert.deepEqual(latestRelayList([older, forged, newer], AUTHOR), {
    createdAt: 200,
    read: [],
    write: ['wss://new.example.com/'],
  });

  const a = signed({ created_at: 500, tags: [['r', 'wss://a.example.com']] });
  const b = signed({ created_at: 500, tags: [['r', 'wss://b.example.com']] });
  const lower = a.id < b.id ? a : b;
  assert.deepEqual(latestRelayList([a, b], AUTHOR).read, parseRelayTags(lower.tags).read);
  assert.equal(latestRelayList([], AUTHOR), null);
});

test('fetchRelayList: REQ を送り、EOSE までの有効なものから一覧を作り、購読を閉じる', async () => {
  FakeSocket.last = null;
  const ev = signed({ tags: [['r', 'wss://a.example.com', 'read'], ['r', 'wss://b.example.com', 'write']] });
  const pending = fetchRelayList(AUTHOR, ONE);
  const socket = FakeSocket.last;
  assert.equal(socket.url, normalizeRelayUrl(INDEXER_RELAY));
  socket.open();
  const [type, subId, filter] = socket.sent[0];
  assert.equal(type, 'REQ');
  assert.deepEqual(filter, { kinds: [10002], authors: [AUTHOR], limit: 5 });
  socket.receive(['EVENT', 'someone-else', signed({ tags: [['r', 'wss://evil.example.com']] })]);
  socket.receive(['EVENT', subId, ev]);
  socket.receive(['EOSE', subId]);
  assert.deepEqual(await pending, {
    createdAt: ev.created_at,
    read: ['wss://a.example.com/'],
    write: ['wss://b.example.com/'],
  });
  assert.deepEqual(socket.sent.at(-1), ['CLOSE', subId]);
  retireLines(FakeSocket); // 読みが残っていなければ、ここで閉じる
  assert.equal(socket.closed, true);
});

test('fetchRelayList: 署名が合わないものしか届かなければ null', async () => {
  FakeSocket.last = null;
  const bad = { ...signed({ tags: [['r', 'wss://evil.example.com']] }), sig: '22'.repeat(64) };
  const pending = fetchRelayList(AUTHOR, ONE);
  const socket = FakeSocket.last;
  socket.open();
  const subId = socket.sent[0][1];
  socket.receive(['EVENT', subId, bad]);
  socket.receive(['EOSE', subId]);
  assert.equal(await pending, null);
});

test('fetchRelayList: 時間切れと接続の失敗は null で、ソケットを閉じる', async () => {
  FakeSocket.last = null;
  const slow = fetchRelayList(AUTHOR, { ...ONE, timeoutMs: 20 });
  const timedOut = FakeSocket.last;
  timedOut.open();
  assert.equal(await slow, null);
  assert.equal(timedOut.closed, true);

  const failed = fetchRelayList(AUTHOR, { ...ONE, timeoutMs: 60000 });
  const broken = FakeSocket.last;
  broken.fail();
  assert.equal(await failed, null);
  assert.equal(broken.closed, true);
});

test('fetchRelayList: wss:// 以外と、公開鍵の形が違うときは接続しない', async () => {
  FakeSocket.last = null;
  assert.equal(await fetchRelayList(AUTHOR, { relays: ['ws://relay.example.com'], WebSocketImpl: FakeSocket }), null);
  assert.equal(await fetchRelayList('not-a-pubkey', { WebSocketImpl: FakeSocket }), null);
  assert.equal(FakeSocket.last, null);
});

test('ownReadUrls: 読み先と書き先（yabu.me を含む）。インデクサーは入れず、同じ先は一度だけ（issue #24）', () => {
  assert.deepEqual(ownReadUrls({ read: ['wss://r.example.test', 'wss://w.example.test/'], write: ['wss://w.example.test/'] }), [
    'wss://r.example.test/',
    'wss://w.example.test/',
    'wss://yabu.me/',
  ]);
  assert.deepEqual(ownReadUrls({ read: [INDEXER_RELAY], write: [] }), ['wss://yabu.me/']);
  assert.deepEqual(ownReadUrls(undefined), ['wss://yabu.me/']);
});

test('relaysFor: 一覧が取れなければ FALLBACK_RELAY を読みにも書きにも使う', async () => {
  assert.equal(FALLBACK_RELAY, 'wss://yabu.me');
  FakeSocket.last = null;
  const pending = relaysFor(AUTHOR, { ...ONE, timeoutMs: 60000 });
  FakeSocket.last.fail();
  assert.deepEqual(await pending, { source: 'fallback', read: ['wss://yabu.me/'], write: ['wss://yabu.me/'] });
});

test('relaysFor: 一覧があればそれを使い、空の側だけ FALLBACK_RELAY にする', async () => {
  FakeSocket.last = null;
  const ev = signed({ tags: [['r', 'wss://a.example.com', 'read']] });
  const pending = relaysFor(AUTHOR, { ...ONE, timeoutMs: 60000 });
  const socket = FakeSocket.last;
  socket.open();
  const subId = socket.sent[0][1];
  socket.receive(['EVENT', subId, ev]);
  socket.receive(['EOSE', subId]);
  assert.deepEqual(await pending, { source: 'indexer', read: ['wss://a.example.com/'], write: ['wss://yabu.me/'] });
});
