import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { queryRelays } from '../../app/relay.js';
import { retireLines } from '../../app/sockets.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x11);
const BOB = keyFromSeed(0x22);
const FILTER = { kinds: [0], authors: [ALICE.pubkey] };

// 接続の代わり。送ったものを残し、届いたものを手で流す
class FakeSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    this.readyState = 0;
    FakeSocket.instances.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.readyState = 1;
    this.onopen?.();
  }
  receive(data) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

// 読みの接続は、続けて使うために少し残る。次のテストには残さない
afterEach(() => retireLines(FakeSocket));

test('各リレーに同じ REQ を送り、EOSE までのイベントを合わせて、購読を閉じる（送るのは REQ と CLOSE だけ）', async () => {
  FakeSocket.instances = [];
  const event = signed(ALICE.sk, { kind: 0, content: '{}' });
  const pending = queryRelays(['wss://r1.example.test', 'wss://r2.example.test'], [FILTER], {
    WebSocketImpl: FakeSocket,
    timeoutMs: 1000,
  });
  const [first, second] = FakeSocket.instances;
  first.open();
  second.open();
  const subId = first.sent[0][1];
  assert.deepEqual(first.sent[0], ['REQ', subId, FILTER]);
  first.receive(['EVENT', subId, event]);
  first.receive(['EOSE', subId]);
  second.receive(['EOSE', second.sent[0][1]]);
  const result = await pending;
  retireLines(FakeSocket); // 読みが残っていなければ、ここで閉じる
  assert.equal(result.reached, 2);
  assert.deepEqual(result.events, [event]);
  for (const socket of [first, second]) {
    assert.deepEqual(socket.sent.at(-1), ['CLOSE', socket.sent[0][1]]);
    assert.equal(socket.closed, true);
    assert.ok(socket.sent.every((message) => message[0] === 'REQ' || message[0] === 'CLOSE'));
  }
});

test('頼んだ条件に合わないもの・署名の合わないものは集めない', async () => {
  FakeSocket.instances = [];
  const pending = queryRelays(['wss://r1.example.test'], [FILTER], { WebSocketImpl: FakeSocket, timeoutMs: 1000 });
  const [socket] = FakeSocket.instances;
  socket.open();
  const subId = socket.sent[0][1];
  const good = signed(ALICE.sk, { kind: 0, content: '{"name":"確か"}' });
  socket.receive(['EVENT', subId, signed(BOB.sk, { kind: 0 })]); // 作者が違う
  socket.receive(['EVENT', subId, { ...good, content: '改ざん' }]); // 内容が変わっている
  socket.receive(['EVENT', subId, good]);
  socket.receive(['EOSE', subId]);
  assert.deepEqual((await pending).events, [good]);
});

test('EOSE が来なければ時間切れで空の結果を返し、接続は閉じる', async () => {
  FakeSocket.instances = [];
  const result = await queryRelays(['wss://r1.example.test'], [FILTER], { WebSocketImpl: FakeSocket, timeoutMs: 20 });
  assert.deepEqual(result, { events: [], reached: 0 });
  assert.equal(FakeSocket.instances[0].closed, true, '何も聞こえない接続は、残さない');
});

test('wss:// でない URL はつながない。ひとつもなければ、すぐ空の結果', async () => {
  FakeSocket.instances = [];
  const result = await queryRelays(['ws://x.example.test', 'https://y.example.test', 'not a url'], [FILTER], {
    WebSocketImpl: FakeSocket,
    timeoutMs: 20,
  });
  assert.deepEqual(result, { events: [], reached: 0 });
  assert.equal(FakeSocket.instances.length, 0);
});

test('接続を作れないリレーは待たない', async () => {
  class Broken {
    constructor() {
      throw new Error('接続できない');
    }
  }
  const result = await queryRelays(['wss://z.example.test'], [FILTER], { WebSocketImpl: Broken, timeoutMs: 5000 });
  assert.deepEqual(result, { events: [], reached: 0 });
});
