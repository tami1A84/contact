import assert from 'node:assert/strict';
import { test } from 'node:test';
import { reasonText, TEXT, writeChange, writeUrls } from '../../app/write.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const ME = keyFromSeed(0x21);
const OTHER = keyFromSeed(0x22);
const FRIEND = keyFromSeed(0x23).pubkey;
const NEW_FRIEND = keyFromSeed(0x24).pubkey;
const WRITE_RELAY = 'wss://write.example.test/';
const YABU = 'wss://yabu.me/';
const INDEXER = 'wss://directory.yabu.me/';
const NOW = 1800000000;

// 読み・署名・送信を差し替える。送られた内容は calls に残す
function harness({ events = [], reached = 1, accept = true, sign = null, now = NOW } = {}) {
  const calls = { query: [], sign: [], publish: [] };
  const deps = {
    route: async () => ({ source: 'indexer', read: [WRITE_RELAY], write: [WRITE_RELAY] }),
    query: async (urls, filters) => {
      calls.query.push({ urls, filters });
      return { events, reached };
    },
    sign: async (template) => {
      calls.sign.push(template);
      return sign ? sign(template) : signed(ME.sk, template);
    },
    publish: async (event, urls) => {
      calls.publish.push({ event, urls });
      return accept
        ? { accepted: [urls[0]], rejected: [] }
        : { accepted: [], rejected: urls.map((url) => ({ url, message: 'blocked' })) };
    },
    now: () => now,
  };
  return { deps, calls };
}

const follow = (change, extra = {}) => ({ type: 'follow', me: ME.pubkey, change, ...extra });
const list = (change, extra = {}) => ({ type: 'list', me: ME.pubkey, change, ...extra });

test('読めたリレーがひとつもなければ、何も署名せず、何も送らない', async () => {
  const { deps, calls } = harness({ reached: 0 });
  const result = await writeChange(follow({ add: FRIEND }), deps);
  assert.equal(result.reason, 'no-read');
  assert.equal(calls.sign.length, 0);
  assert.equal(calls.publish.length, 0);
});

test('連絡先に足す：いちばん新しい kind:3 に、p タグを1つ足す。ほかのタグと内容はそのまま', async () => {
  const older = signed(ME.sk, { kind: 3, created_at: NOW - 500, tags: [['p', NEW_FRIEND]] });
  const latest = signed(ME.sk, {
    kind: 3,
    created_at: NOW - 100,
    tags: [['p', FRIEND, 'wss://hint.example.test', 'bob'], ['x', 'keep']],
    content: '{"wss://relay.example.test":{"read":true}}',
  });
  const { deps, calls } = harness({ events: [older, latest] });
  const result = await writeChange(follow({ add: NEW_FRIEND }), deps);

  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(calls.publish.length, 1);
  const [{ event, urls }] = calls.publish;
  assert.deepEqual(event.tags, [
    ['p', FRIEND, 'wss://hint.example.test', 'bob'],
    ['x', 'keep'],
    ['p', NEW_FRIEND],
  ]);
  assert.equal(event.content, latest.content);
  assert.equal(event.created_at, NOW);
  assert.equal(event.pubkey, ME.pubkey);
  assert.deepEqual(urls, [WRITE_RELAY, YABU]);
  assert.equal(urls.includes(INDEXER), false, 'インデクサーには書かない（オーナーの指定）');
});

test('読み直した結果が、すでに入っている人と同じなら、何も送らない', async () => {
  const latest = signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [['p', FRIEND]] });
  const { deps, calls } = harness({ events: [latest] });
  const result = await writeChange(follow({ add: FRIEND }), deps);
  assert.deepEqual(result, { ok: true, changed: false });
  assert.equal(calls.sign.length, 0);
  assert.equal(calls.publish.length, 0);
});

test('expectExisting のとき、読み直して一覧が無ければ作らない（ほかの連絡先を消さないため）', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(follow({ add: FRIEND }, { expectExisting: true }), deps);
  assert.equal(result.reason, 'no-latest');
  assert.equal(calls.publish.length, 0);
});

test('一覧がまだ無い人（読み終わって0人）の最初の追加は、新しい kind:3 を作る', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(follow({ add: FRIEND }), deps);
  assert.equal(result.ok, true);
  assert.deepEqual(calls.publish[0].event.tags, [['p', FRIEND]]);
  assert.equal(calls.publish[0].event.content, '');
});

test('作者の違う kind:3 や、ほかの種類は、読んでも元にしない', async () => {
  const stranger = signed(OTHER.sk, { kind: 3, created_at: NOW - 10, tags: [['p', NEW_FRIEND]] });
  const { deps, calls } = harness({ events: [stranger] });
  const result = await writeChange(follow({ add: FRIEND }, { expectExisting: true }), deps);
  assert.equal(result.reason, 'no-latest');
  assert.equal(calls.publish.length, 0);
});

test('最後の1人を外すときは、書かずに人数を返す。確認したあとだけ送る', async () => {
  const latest = signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [['p', FRIEND]] });
  const first = harness({ events: [latest] });
  const stopped = await writeChange(follow({ remove: FRIEND }, { expectExisting: true }), first.deps);
  assert.deepEqual(stopped, { ok: false, reason: 'shrinks', before: 1, after: 0 });
  assert.equal(first.calls.publish.length, 0);

  const second = harness({ events: [latest] });
  const confirmed = await writeChange(follow({ remove: FRIEND }, { expectExisting: true, confirmed: true }), second.deps);
  assert.equal(confirmed.ok, true);
  assert.deepEqual(second.calls.publish[0].event.tags, []);
});

test('署名の結果が、作った下書きと合わなければ、送らない（作者違い・タグ違い）', async () => {
  const latest = signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [] });
  const tampered = harness({
    events: [latest],
    sign: (template) => signed(ME.sk, { ...template, tags: [['p', OTHER.pubkey]] }),
  });
  assert.equal((await writeChange(follow({ add: FRIEND }), tampered.deps)).reason, 'bad-signature');
  assert.equal(tampered.calls.publish.length, 0);

  const stranger = harness({ events: [latest], sign: (template) => signed(OTHER.sk, template) });
  assert.equal((await writeChange(follow({ add: FRIEND }), stranger.deps)).reason, 'bad-signature');
  assert.equal(stranger.calls.publish.length, 0);
});

test('拡張機能か署名アプリが理由を持っているときは、その文を出す。送らない', async () => {
  const refused = harness({
    events: [signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [] })],
    sign: () => {
      throw Object.assign(new Error('拡張機能が署名しませんでした。'), { name: 'SignerError' });
    },
  });
  const result = await writeChange(follow({ add: FRIEND }), refused.deps);
  assert.equal(reasonText(result), '拡張機能が署名しませんでした。');
  assert.equal(refused.calls.publish.length, 0);
});

test('署名を取り消されたら sign-cancelled、ほかの失敗は sign-failed。どちらも送らない', async () => {
  const latest = signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [] });
  const cancelled = harness({
    events: [latest],
    sign: () => {
      throw Object.assign(new Error('cancelled'), { name: 'NotAllowedError' });
    },
  });
  assert.equal((await writeChange(follow({ add: FRIEND }), cancelled.deps)).reason, 'sign-cancelled');
  assert.equal(cancelled.calls.publish.length, 0);

  const broken = harness({
    events: [latest],
    sign: () => {
      throw new Error('boom');
    },
  });
  assert.equal((await writeChange(follow({ add: FRIEND }), broken.deps)).reason, 'sign-failed');
});

test('どのリレーも受け付けなければ rejected。1つでも受け付ければ成功', async () => {
  const latest = signed(ME.sk, { kind: 3, created_at: NOW - 10, tags: [] });
  const refused = harness({ events: [latest], accept: false });
  const result = await writeChange(follow({ add: FRIEND }), refused.deps);
  assert.equal(result.reason, 'rejected');
  assert.equal(result.rejected.length, 2);

  const accepted = harness({ events: [latest], accept: true });
  assert.equal((await writeChange(follow({ add: FRIEND }), accepted.deps)).ok, true);
});

test('書き込みは一つずつ。前の送信が終わるまで、次の読み込みは始めない（同じ一覧を同時に書いて消えないため）', async () => {
  const order = [];
  let releaseFirst;
  const hold = new Promise((resolve) => {
    releaseFirst = resolve;
  });
  const base = harness({ events: [] }).deps;
  const first = writeChange(follow({ add: FRIEND }), {
    ...base,
    query: async () => {
      order.push('query-1');
      return { events: [], reached: 1 };
    },
    publish: async (event, urls) => {
      order.push('publish-1');
      await hold;
      order.push('published-1');
      return { accepted: [urls[0]], rejected: [] };
    },
  });
  const second = writeChange(follow({ add: NEW_FRIEND }), {
    ...base,
    query: async () => {
      order.push('query-2');
      return { events: [], reached: 1 };
    },
    publish: async (event, urls) => {
      order.push('publish-2');
      return { accepted: [urls[0]], rejected: [] };
    },
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.deepEqual(order, ['query-1', 'publish-1']);
  releaseFirst();
  const results = await Promise.all([first, second]);
  assert.deepEqual(
    results.map((r) => r.ok),
    [true, true],
  );
  assert.deepEqual(order, ['query-1', 'publish-1', 'published-1', 'query-2', 'publish-2']);
});

test('リストに入れる：同じ d の、作者が自分の一覧だけを元にする。ほかの d は見ない', async () => {
  const mine = signed(ME.sk, { kind: 30000, created_at: NOW - 10, tags: [['d', 'family'], ['title', '家族']] });
  const otherList = signed(ME.sk, { kind: 30000, created_at: NOW - 5, tags: [['d', 'work'], ['title', '仕事']] });
  const theirs = signed(OTHER.sk, { kind: 30000, created_at: NOW - 1, tags: [['d', 'family'], ['title', '他人']] });
  const { deps, calls } = harness({ events: [otherList, theirs, mine] });
  const result = await writeChange(list({ d: 'family', add: FRIEND }, { expectExisting: true }), deps);
  assert.equal(result.ok, true);
  const [{ event }] = calls.publish;
  assert.deepEqual(event.tags, [['d', 'family'], ['title', '家族'], ['p', FRIEND]]);
  assert.equal(event.kind, 30000);
});

test('リストの一覧が読めなければ（expectExisting）、新しく作らない', async () => {
  const { deps, calls } = harness({ events: [signed(ME.sk, { kind: 30000, tags: [['d', 'work']] })] });
  const result = await writeChange(list({ d: 'family', add: FRIEND }, { expectExisting: true }), deps);
  assert.equal(result.reason, 'no-latest');
  assert.equal(calls.publish.length, 0);
});

test('リストを新しく作る：名前と d を付け、中身は空。送るのは作ったものだけ', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(list({ d: 'l-abc123', title: '家族', add: FRIEND }), deps);
  assert.equal(result.ok, true);
  assert.deepEqual(calls.publish[0].event.tags, [['d', 'l-abc123'], ['title', '家族'], ['p', FRIEND]]);
  assert.equal(calls.publish[0].event.content, '');
});

test('リストの d がなければ、読まずに止める。自分のアカウントがなければ、読まずに止める', async () => {
  const { deps, calls } = harness({ events: [] });
  assert.equal((await writeChange(list({ add: FRIEND }), deps)).reason, 'bad-id');
  assert.equal((await writeChange({ type: 'follow', me: '', change: { add: FRIEND } }, deps)).reason, 'no-account');
  assert.equal(calls.query.length, 0);
});

test('自分を連絡先に入れようとしたら、self で止める', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(follow({ add: ME.pubkey }), deps);
  assert.equal(result.reason, 'self');
  assert.equal(calls.publish.length, 0);
});

test('書き込み先は、ご自身の書き込み用リレーと yabu.me。インデクサーは入れない', () => {
  assert.deepEqual(writeUrls({ write: ['wss://directory.yabu.me', 'wss://yabu.me', 'wss://a.example.test'] }), [
    YABU,
    'wss://a.example.test/',
  ]);
  assert.deepEqual(writeUrls(undefined), [YABU]);
  assert.deepEqual(writeUrls({ write: [WRITE_RELAY] }), [WRITE_RELAY, YABU]);
  assert.deepEqual(writeUrls({ write: [INDEXER] }), [YABU]);
});

test('ご自身の一覧がインデクサーだけのときも、yabu.me には送る（インデクサーには送らない）', async () => {
  const { deps, calls } = harness({ events: [] });
  const indexerOnly = { ...deps, route: async () => ({ source: 'indexer', read: [WRITE_RELAY], write: [INDEXER] }) };
  const result = await writeChange(follow({ add: FRIEND }), indexerOnly);
  assert.equal(result.ok, true);
  assert.deepEqual(calls.publish[0].urls, [YABU]);
});

test('理由ごとの文言。知らない理由は、書き込めなかった旨にまとめる', () => {
  assert.equal(reasonText({ reason: 'no-read' }), TEXT['no-read']);
  assert.equal(reasonText({ reason: 'rejected' }), TEXT.rejected);
  assert.equal(reasonText({ reason: 'something-new' }), TEXT.failed);
  assert.equal(reasonText(undefined), TEXT.failed);
});

test('マイカード：最新は、読み先と書き先の両方から探す。送るのは書き先（と yabu.me）だけ。インデクサーは使わない', async () => {
  const READ = 'wss://read.example.test/';
  const latest = signed(ME.sk, {
    kind: 0,
    created_at: NOW - 100,
    content: JSON.stringify({ name: '太郎', picture: 'https://img.example.test/p.png' }),
  });
  const { deps, calls } = harness({ events: [latest] });
  deps.route = async () => ({ source: 'indexer', read: [READ, INDEXER], write: [WRITE_RELAY] });
  const result = await writeChange({ type: 'profile', me: ME.pubkey, change: { about: 'はじめまして' } }, deps);

  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(calls.query[0].urls, [READ, WRITE_RELAY, YABU]);
  assert.deepEqual(calls.query[0].filters, [{ kinds: [0], authors: [ME.pubkey] }]);
  assert.deepEqual(calls.publish[0].urls, [WRITE_RELAY, YABU]);
  assert.equal(calls.publish[0].event.kind, 0);
  assert.deepEqual(JSON.parse(calls.publish[0].event.content), {
    name: '太郎',
    picture: 'https://img.example.test/p.png',
    about: 'はじめまして',
  });
});

test('マイカード：最新が無ければ、読めていても書かない（作らない）', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange({ type: 'profile', me: ME.pubkey, change: { name: '太郎' } }, deps);
  assert.equal(result.reason, 'no-profile');
  assert.equal(calls.sign.length, 0);
  assert.equal(calls.publish.length, 0);
});

test('リストの名前を変える：中の人と、ほかのタグは残し、title だけを替える', async () => {
  const latest = signed(ME.sk, {
    kind: 30000,
    created_at: NOW - 100,
    tags: [['d', 'l-1'], ['title', '家族'], ['p', FRIEND], ['x', 'keep']],
  });
  const { deps, calls } = harness({ events: [latest] });
  const result = await writeChange(list({ d: 'l-1', title: '家族・親戚' }, { expectExisting: true }), deps);

  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(calls.publish[0].event.tags, [
    ['d', 'l-1'],
    ['title', '家族・親戚'],
    ['p', FRIEND],
    ['x', 'keep'],
  ]);
  assert.equal(calls.publish[0].event.content, '');
});

test('リストの名前を変える：名前が同じなら、署名も送信もしない', async () => {
  const latest = signed(ME.sk, { kind: 30000, created_at: NOW - 100, tags: [['d', 'l-1'], ['title', '家族']] });
  const { deps, calls } = harness({ events: [latest] });
  const result = await writeChange(list({ d: 'l-1', title: '家族' }, { expectExisting: true }), deps);
  assert.deepEqual(result, { ok: true, changed: false });
  assert.equal(calls.sign.length, 0);
  assert.equal(calls.publish.length, 0);
});

test('リストの名前を変える：読み直して一覧が無ければ書かない（no-latest）', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(list({ d: 'l-1', title: '家族' }, { expectExisting: true }), deps);
  assert.equal(result.reason, 'no-latest');
  assert.equal(calls.publish.length, 0);
});

const del = (change, extra = {}) => ({ type: 'list-delete', me: ME.pubkey, change, expectExisting: true, ...extra });

test('リストの削除：kind:5 を、ご自身の書き込み用リレーと yabu.me に送る。インデクサーには送らない', async () => {
  const latest = signed(ME.sk, {
    kind: 30000,
    created_at: NOW - 100,
    tags: [['d', 'l-1'], ['title', '家族'], ['p', FRIEND]],
    content: '',
  });
  const { deps, calls } = harness({ events: [latest] });
  const result = await writeChange(del({ d: 'l-1' }), deps);

  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.deepEqual(calls.query[0].urls, [WRITE_RELAY, YABU]);
  assert.deepEqual(calls.query[0].filters, [{ kinds: [30000], authors: [ME.pubkey], '#d': ['l-1'] }]);
  assert.deepEqual(calls.publish[0].urls, [WRITE_RELAY, YABU]);
  assert.equal(calls.publish[0].urls.includes(INDEXER), false);
  assert.equal(calls.publish[0].event.kind, 5);
  assert.equal(calls.publish[0].event.created_at, NOW);
  assert.deepEqual(calls.publish[0].event.tags, [
    ['a', `30000:${ME.pubkey}:l-1`],
    ['k', '30000'],
  ]);
});

test('リストの削除：読み直して一覧が無ければ、消す依頼は作らない（no-latest）', async () => {
  const { deps, calls } = harness({ events: [] });
  const result = await writeChange(del({ d: 'l-1' }), deps);
  assert.equal(result.reason, 'no-latest');
  assert.equal(calls.sign.length, 0);
  assert.equal(calls.publish.length, 0);
});

test('リストの削除：どのリレーも受け付けなければ、失敗として返す', async () => {
  const latest = signed(ME.sk, { kind: 30000, created_at: NOW - 100, tags: [['d', 'l-1']], content: '' });
  const { deps } = harness({ events: [latest], accept: false });
  const result = await writeChange(del({ d: 'l-1' }), deps);
  assert.equal(result.reason, 'rejected');
});
