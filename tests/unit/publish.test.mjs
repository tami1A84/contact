import assert from 'node:assert/strict';
import { test } from 'node:test';
import { publishEvent } from '../../app/publish.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const ALICE = keyFromSeed(0x11);
const EVENT = signed(ALICE.sk, { kind: 30000, tags: [['d', 'x']], content: '' });

// 接続の代わり。送ったものを残し、届いたものを手で流す
class FakeSocket {
  static instances = [];
  constructor(url) {
    this.url = url;
    this.sent = [];
    this.closed = false;
    FakeSocket.instances.push(this);
  }
  send(text) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  open() {
    this.onopen?.();
  }
  receive(data) {
    this.onmessage?.({ data: JSON.stringify(data) });
  }
}

test('各リレーに EVENT を1回だけ送り、OK の true を返したリレーを accepted に入れる（送るのは EVENT だけ）', async () => {
  FakeSocket.instances = [];
  const pending = publishEvent(EVENT, ['wss://r1.example.test', 'wss://r2.example.test'], {
    WebSocketImpl: FakeSocket,
    timeoutMs: 1000,
  });
  const [first, second] = FakeSocket.instances;
  first.open();
  second.open();
  first.receive(['OK', EVENT.id, true, '']);
  second.receive(['OK', EVENT.id, false, 'blocked: この鍵は使えません']);
  const result = await pending;
  assert.deepEqual(result.accepted, ['wss://r1.example.test/']);
  assert.deepEqual(result.rejected, [{ url: 'wss://r2.example.test/', message: 'blocked: この鍵は使えません' }]);
  for (const socket of [first, second]) {
    assert.deepEqual(socket.sent, [['EVENT', EVENT]]);
    assert.equal(socket.closed, true);
  }
});

test('ほかのイベントへの OK は無視し、返事がないリレーは no-reply にする', async () => {
  FakeSocket.instances = [];
  const pending = publishEvent(EVENT, ['wss://slow.example.test'], { WebSocketImpl: FakeSocket, timeoutMs: 30 });
  const [socket] = FakeSocket.instances;
  socket.open();
  socket.receive(['OK', 'f'.repeat(64), true, '']);
  const result = await pending;
  assert.deepEqual(result.accepted, []);
  assert.deepEqual(result.rejected, [{ url: 'wss://slow.example.test/', message: 'no-reply' }]);
  assert.equal(socket.closed, true);
});

test('接続が切れたとき、つながらなかったとき、形の合わないイベントは送らない', async () => {
  FakeSocket.instances = [];
  const pending = publishEvent(EVENT, ['wss://dropped.example.test'], { WebSocketImpl: FakeSocket, timeoutMs: 1000 });
  FakeSocket.instances[0].onclose?.();
  assert.deepEqual((await pending).rejected, [{ url: 'wss://dropped.example.test/', message: 'connection-closed' }]);

  const refused = await publishEvent(EVENT, ['wss://refused.example.test'], {
    WebSocketImpl: class {
      constructor() {
        throw new Error('no network');
      }
    },
  });
  assert.deepEqual(refused.rejected, [{ url: 'wss://refused.example.test/', message: 'connect-failed' }]);

  FakeSocket.instances = [];
  const broken = await publishEvent({ ...EVENT, sig: '00'.repeat(64) }, ['wss://r1.example.test'], { WebSocketImpl: FakeSocket });
  assert.deepEqual(broken.rejected, [{ url: '', message: 'invalid-event' }]);
  assert.equal(FakeSocket.instances.length, 0);
});

test('どのリレーにも送れないとき（wss 以外しかない）は no-relay', async () => {
  const result = await publishEvent(EVENT, ['ws://plain.example.test', 'https://web.example.test'], { WebSocketImpl: FakeSocket });
  assert.deepEqual(result.rejected, [{ url: '', message: 'no-relay' }]);
});
