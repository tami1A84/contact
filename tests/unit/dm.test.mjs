// 連絡先カードから送るメッセージ（app/dm.js。issue #20）。NIP-17 の包み方と送り先を、モックのリレーで確かめる。
// 鍵はテストで作った使い捨てのもの（本物の鍵やリレーには触らない）。
import test from 'node:test';
import assert from 'node:assert/strict';
import { bytesToHex, secp256k1 } from '../../app/vendor/nostr.js';
import { isValidEvent } from '../../app/events.js';
import { nip44Decrypt, nip44Encrypt } from '../../app/nip44.js';
import { publicKeyOf, signWithSecret } from '../../app/local-sign.js';
import {
  KIND_CHAT,
  KIND_SEAL,
  KIND_WRAP,
  inboxRelaysOf,
  latestInbox,
  makeRumor,
  messageProblem,
  sendDirectMessage,
  wrapFor,
} from '../../app/dm.js';

const newKey = () => bytesToHex(secp256k1.utils.randomSecretKey());
const MY_SECRET = newKey();
const PEER_SECRET = newKey();
const ME = publicKeyOf(MY_SECRET);
const PEER = publicKeyOf(PEER_SECRET);
const me = {
  encryptForMe: (peer, text) => nip44Encrypt(MY_SECRET, peer, text),
  signAsMe: async (template) => signWithSecret(template, MY_SECRET),
};

function inboxEvent(secret, relays, createdAt = 1000) {
  return signWithSecret({ kind: 10050, created_at: createdAt, tags: relays.map((r) => ['relay', r]), content: '' }, secret);
}

// 包みを開く（受け取る人の鍵で）。wrap → seal → rumor
async function open(wrap, secret) {
  const seal = JSON.parse(await nip44Decrypt(secret, wrap.pubkey, wrap.content));
  const rumor = JSON.parse(await nip44Decrypt(secret, seal.pubkey, seal.content));
  return { seal, rumor };
}

test('本文：空と空白だけは送らず、長すぎるものも送らない', () => {
  assert.equal(messageProblem(''), 'empty');
  assert.equal(messageProblem('  \n '), 'empty');
  assert.equal(messageProblem('こんにちは'), null);
  assert.equal(messageProblem('あ'.repeat(20000)), 'too-long');
});

test('kind:14 は署名せず、p タグは相手、pubkey は自分', () => {
  const rumor = makeRumor(ME, PEER, 'やあ', 1700000000);
  assert.equal(rumor.kind, KIND_CHAT);
  assert.equal(rumor.pubkey, ME);
  assert.deepEqual(rumor.tags, [['p', PEER]]);
  assert.equal(rumor.sig, undefined);
  assert.match(rumor.id, /^[0-9a-f]{64}$/);
});

test('受信用のリレー：wss だけ、重ならず、3つまで。いちばん新しい、確かめが通ったものを使う', () => {
  const old = inboxEvent(PEER_SECRET, ['wss://old.example'], 100);
  const fresh = inboxEvent(PEER_SECRET, ['wss://a.example', 'wss://a.example', 'https://b.example', 'wss://c.example', 'wss://d.example', 'wss://e.example'], 200);
  const forged = { ...inboxEvent(PEER_SECRET, ['wss://evil.example'], 300), sig: '0'.repeat(128) };
  const other = inboxEvent(MY_SECRET, ['wss://mine.example'], 400);
  const latest = latestInbox([old, fresh, forged, other], PEER);
  assert.equal(latest.id, fresh.id);
  assert.deepEqual(inboxRelaysOf(latest), ['wss://a.example/', 'wss://c.example/', 'wss://d.example/']);
});

test('包み：seal は自分の署名で tags は空、gift wrap は使い捨ての鍵で p は宛先だけ。相手が開ける', async () => {
  const rumor = makeRumor(ME, PEER, 'テスト');
  const wrap = await wrapFor(rumor, PEER, me);
  assert.equal(wrap.kind, KIND_WRAP);
  assert.ok(isValidEvent(wrap));
  assert.notEqual(wrap.pubkey, ME);
  assert.deepEqual(wrap.tags, [['p', PEER]]);
  assert.ok(wrap.created_at <= Math.floor(Date.now() / 1000));
  const { seal, rumor: opened } = await open(wrap, PEER_SECRET);
  assert.equal(seal.kind, KIND_SEAL);
  assert.equal(seal.pubkey, ME);
  assert.deepEqual(seal.tags, []);
  assert.ok(isValidEvent(seal));
  assert.deepEqual(opened, rumor);
});

test('包みごとに使い捨ての鍵が変わる', async () => {
  const rumor = makeRumor(ME, PEER, 'テスト');
  const a = await wrapFor(rumor, PEER, me);
  const b = await wrapFor(rumor, PEER, me);
  assert.notEqual(a.pubkey, b.pubkey);
});

function fakeRelays({ peerInbox, ownInbox, accept = true }) {
  const published = [];
  return {
    published,
    deps: {
      ...me,
      query: async (_relays, filters) => {
        const author = filters[0].authors[0];
        const events = [];
        if (author === PEER && peerInbox) events.push(inboxEvent(PEER_SECRET, peerInbox));
        if (author === ME && ownInbox) events.push(inboxEvent(MY_SECRET, ownInbox));
        return { events, reached: 1 };
      },
      publish: async (event, relays) => {
        published.push({ event, relays });
        return { accepted: accept ? relays : [], rejected: accept ? [] : relays.map((url) => ({ url, message: 'no' })) };
      },
    },
  };
}

test('送る：相手の受信用のリレーへ相手宛て、自分の受信用のリレーへ自分宛て', async () => {
  const relays = fakeRelays({ peerInbox: ['wss://peer.example'], ownInbox: ['wss://mine.example'] });
  const result = await sendDirectMessage({ me: ME, peer: PEER, text: 'こんにちは', deps: relays.deps });
  assert.equal(result.status, 'sent');
  assert.equal(result.selfCopy, 'sent');
  assert.equal(relays.published.length, 2);
  const [toPeer, toSelf] = relays.published;
  assert.deepEqual(toPeer.relays, ['wss://peer.example/']);
  assert.deepEqual(toPeer.event.tags, [['p', PEER]]);
  assert.deepEqual(toSelf.relays, ['wss://mine.example/']);
  assert.deepEqual(toSelf.event.tags, [['p', ME]]);
  assert.equal((await open(toPeer.event, PEER_SECRET)).rumor.content, 'こんにちは');
  assert.equal((await open(toSelf.event, MY_SECRET)).rumor.content, 'こんにちは');
});

test('相手が受け取りの設定をしていなければ、何も送らない', async () => {
  const relays = fakeRelays({ peerInbox: null, ownInbox: ['wss://mine.example'] });
  const result = await sendDirectMessage({ me: ME, peer: PEER, text: 'こんにちは', deps: relays.deps });
  assert.equal(result.status, 'no-inbox');
  assert.equal(relays.published.length, 0);
});

test('自分の受信用のリレーがなければ、相手宛てだけを送り、自分宛ては no-inbox と返す', async () => {
  const relays = fakeRelays({ peerInbox: ['wss://peer.example'], ownInbox: null });
  const result = await sendDirectMessage({ me: ME, peer: PEER, text: 'こんにちは', deps: relays.deps });
  assert.equal(result.status, 'sent');
  assert.equal(result.selfCopy, 'no-inbox');
  assert.equal(relays.published.length, 1);
});

test('相手のどのリレーも受け取らなければ failed', async () => {
  const relays = fakeRelays({ peerInbox: ['wss://peer.example'], ownInbox: null, accept: false });
  const result = await sendDirectMessage({ me: ME, peer: PEER, text: 'こんにちは', deps: relays.deps });
  assert.equal(result.status, 'failed');
});

test('自分の受信用のリレーが自分宛てを受け取らなければ、selfCopy は failed（相手に届けば sent）', async () => {
  const relays = fakeRelays({ peerInbox: ['wss://peer.example'], ownInbox: ['wss://mine.example'] });
  const publish = relays.deps.publish;
  relays.deps.publish = async (event, urls) =>
    urls[0] === 'wss://mine.example/' ? { accepted: [], rejected: [{ url: urls[0], message: 'no' }] } : publish(event, urls);
  const result = await sendDirectMessage({ me: ME, peer: PEER, text: 'こんにちは', deps: relays.deps });
  assert.equal(result.status, 'sent');
  assert.equal(result.selfCopy, 'failed');
});
