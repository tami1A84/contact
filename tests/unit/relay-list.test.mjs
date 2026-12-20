import { test } from 'node:test';
import assert from 'node:assert/strict';
import { schnorr } from '@noble/curves/secp256k1.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, hexToBytes, randomBytes } from '@noble/hashes/utils.js';
import {
  FALLBACK_RELAY,
  INDEXER_RELAY,
  fetchRelayList,
  isValidRelayListEvent,
  latestRelayList,
  normalizeRelayUrl,
  ownReadUrls,
  parseRelayTags,
  relaysFor,
} from '../../app/relay-list.js';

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
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.last = this;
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

test('問い合わせ先はオーナーの指定どおり、インデクサーの wss://', () => {
  assert.equal(INDEXER_RELAY, 'wss://directory.yabu.me');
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
  const pending = fetchRelayList(AUTHOR, { WebSocketImpl: FakeSocket });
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
  assert.equal(socket.closed, true);
});

test('fetchRelayList: 署名が合わないものしか届かなければ null', async () => {
  FakeSocket.last = null;
  const bad = { ...signed({ tags: [['r', 'wss://evil.example.com']] }), sig: '22'.repeat(64) };
  const pending = fetchRelayList(AUTHOR, { WebSocketImpl: FakeSocket });
  const socket = FakeSocket.last;
  socket.open();
  const subId = socket.sent[0][1];
  socket.receive(['EVENT', subId, bad]);
  socket.receive(['EOSE', subId]);
  assert.equal(await pending, null);
});

test('fetchRelayList: 時間切れと接続の失敗は null で、ソケットを閉じる', async () => {
  FakeSocket.last = null;
  const slow = fetchRelayList(AUTHOR, { WebSocketImpl: FakeSocket, timeoutMs: 20 });
  const timedOut = FakeSocket.last;
  timedOut.open();
  assert.equal(await slow, null);
  assert.equal(timedOut.closed, true);

  const failed = fetchRelayList(AUTHOR, { WebSocketImpl: FakeSocket, timeoutMs: 60000 });
  const broken = FakeSocket.last;
  broken.fail();
  assert.equal(await failed, null);
  assert.equal(broken.closed, true);
});

test('fetchRelayList: wss:// 以外と、公開鍵の形が違うときは接続しない', async () => {
  FakeSocket.last = null;
  assert.equal(await fetchRelayList(AUTHOR, { relay: 'ws://relay.example.com', WebSocketImpl: FakeSocket }), null);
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
  const pending = relaysFor(AUTHOR, { WebSocketImpl: FakeSocket, timeoutMs: 60000 });
  FakeSocket.last.fail();
  assert.deepEqual(await pending, { source: 'fallback', read: ['wss://yabu.me/'], write: ['wss://yabu.me/'] });
});

test('relaysFor: 一覧があればそれを使い、空の側だけ FALLBACK_RELAY にする', async () => {
  FakeSocket.last = null;
  const ev = signed({ tags: [['r', 'wss://a.example.com', 'read']] });
  const pending = relaysFor(AUTHOR, { WebSocketImpl: FakeSocket, timeoutMs: 60000 });
  const socket = FakeSocket.last;
  socket.open();
  const subId = socket.sent[0][1];
  socket.receive(['EVENT', subId, ev]);
  socket.receive(['EOSE', subId]);
  assert.deepEqual(await pending, { source: 'indexer', read: ['wss://a.example.com/'], write: ['wss://yabu.me/'] });
});
