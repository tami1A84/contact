import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanProfileField, PROFILE_FIELDS, planProfileWrite } from '../../app/profile-write.js';
import { keyFromSeed, signed } from '../support/signing.mjs';

const OWNER = keyFromSeed(0x31);
const OTHER = keyFromSeed(0x32);
const NOW = 1800000000;

// 署名済みの kind:0（作者は OWNER）。planProfileWrite は id と署名を見ないが、形は本物と同じにする
const profileEvent = (content, extra = {}) => signed(OWNER.sk, { kind: 0, created_at: NOW - 100, tags: [], content, ...extra });

test('変えた項目だけを当て、知らない項目（画像・認証済みアドレス・独自の項目）はそのまま残す', () => {
  const latest = profileEvent(
    JSON.stringify({
      name: '太郎',
      about: '前の自己紹介',
      picture: 'https://img.example.test/a.png',
      nip05: 'taro@example.test',
      custom: { keep: [1, 2] },
    }),
    { tags: [['client', 'example']] },
  );
  const result = planProfileWrite({
    latest,
    me: OWNER.pubkey,
    change: { name: '太郎二世', about: '前の自己紹介' },
    now: NOW,
  });

  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
  assert.equal(result.template.kind, 0);
  assert.deepEqual(JSON.parse(result.template.content), {
    name: '太郎二世',
    about: '前の自己紹介',
    picture: 'https://img.example.test/a.png',
    nip05: 'taro@example.test',
    custom: { keep: [1, 2] },
  });
  assert.deepEqual(result.template.tags, [['client', 'example']]);
  assert.equal(result.template.created_at, NOW);
});

test('created_at は、元より必ず新しい（同じ秒や、元より未来の時刻でも）', () => {
  const latest = profileEvent('{"name":"太郎"}', { created_at: NOW + 50 });
  const result = planProfileWrite({ latest, me: OWNER.pubkey, change: { name: '次郎' }, now: NOW });
  assert.equal(result.template.created_at, NOW + 51);
});

test('空の文字を入れると、その項目のキーを外す（ほかの項目は残す）', () => {
  const latest = profileEvent('{"name":"太郎","website":"https://a.example.test/","lud16":"taro@ln.example.test"}');
  const result = planProfileWrite({ latest, me: OWNER.pubkey, change: { website: '  ', lud16: '' }, now: NOW });
  assert.equal(result.changed, true);
  assert.deepEqual(JSON.parse(result.template.content), { name: '太郎' });
});

test('変わらない内容なら changed は false（送らなくてよい）。前後の空白は整えてから比べる', () => {
  const latest = profileEvent('{"name":"太郎","about":"  こんにちは  "}');
  const result = planProfileWrite({ latest, me: OWNER.pubkey, change: { name: '太郎', about: 'こんにちは' }, now: NOW });
  assert.equal(result.ok, true);
  assert.equal(result.changed, false);
});

test('整えると同じになる項目は、中身をそのまま残す（制御文字を含む名前を、書き換えない）', () => {
  const latest = profileEvent(JSON.stringify({ name: 'Ta\u0007ro', about: '前' }));
  // 表示と同じ形（制御文字は空白になる）で入れ直しても、name は元のまま残る
  const result = planProfileWrite({ latest, me: OWNER.pubkey, change: { name: 'Ta ro', about: '後' }, now: NOW });
  const content = JSON.parse(result.template.content);
  assert.equal(content.name, 'Ta\u0007ro');
  assert.equal(content.about, '後');
});

test('今の基準に合わない項目でも、変えないなら断らない（ほかの項目だけを書ける）', () => {
  const latest = profileEvent(JSON.stringify({ name: '太郎', website: 'http://old.example.test/', lud16: 'taro' }));
  const result = planProfileWrite({
    latest,
    me: OWNER.pubkey,
    change: { name: '次郎', website: 'http://old.example.test/', lud16: 'taro' },
    now: NOW,
  });
  assert.equal(result.ok, true);
  assert.deepEqual(JSON.parse(result.template.content), { name: '次郎', website: 'http://old.example.test/', lud16: 'taro' });
});

test('マイカードが無いときは書かない（作るのは今回の対象外）', () => {
  assert.equal(planProfileWrite({ latest: null, me: OWNER.pubkey, change: { name: '太郎' }, now: NOW }).reason, 'no-profile');
});

test('中身が JSON のオブジェクトでなければ書かない（ほかの項目を消さないため）', () => {
  for (const content of ['', 'not json', '[1,2]', '"text"', 'null']) {
    const result = planProfileWrite({ latest: profileEvent(content), me: OWNER.pubkey, change: { name: '太郎' }, now: NOW });
    assert.equal(result.reason, 'bad-profile', content);
  }
});

test('作者が自分でない、または kind:0 でないものは書かない', () => {
  const someoneElse = signed(OTHER.sk, { kind: 0, created_at: NOW - 100, content: '{}' });
  const notProfile = signed(OWNER.sk, { kind: 3, created_at: NOW - 100, content: '{}' });
  assert.equal(planProfileWrite({ latest: someoneElse, me: OWNER.pubkey, change: { name: 'x' }, now: NOW }).reason, 'wrong-event');
  assert.equal(planProfileWrite({ latest: notProfile, me: OWNER.pubkey, change: { name: 'x' }, now: NOW }).reason, 'wrong-event');
});

test('自分の公開鍵の形でなければ書かない', () => {
  assert.equal(planProfileWrite({ latest: profileEvent('{}'), me: 'abc', change: { name: 'x' }, now: NOW }).reason, 'no-account');
});

test('入れた内容の形が違う、または、この画面で変えない項目（nip05 など）は断る', () => {
  const latest = profileEvent('{"name":"太郎"}');
  const refused = [
    { website: 'http://a.example.test' },
    { website: 'not a url' },
    { lud16: 'taro' },
    { nip05: 'taro@example.test' },
    { picture: 'https://img.example.test/a.png' },
  ];
  for (const change of refused) {
    const result = planProfileWrite({ latest, me: OWNER.pubkey, change, now: NOW });
    assert.equal(result.reason, 'bad-field', JSON.stringify(change));
  }
});

test('ウェブサイトとライトニングアドレスは、形が合えば入る（前後の空白は消す）', () => {
  const result = planProfileWrite({
    latest: profileEvent('{}'),
    me: OWNER.pubkey,
    change: { website: ' https://a.example.test/me ', lud16: 'taro@ln.example.test' },
    now: NOW,
  });
  assert.deepEqual(JSON.parse(result.template.content), {
    website: 'https://a.example.test/me',
    lud16: 'taro@ln.example.test',
  });
});

test('自分の公開鍵は、大文字で指定されても作者として一致する', () => {
  const result = planProfileWrite({
    latest: profileEvent('{}'),
    me: OWNER.pubkey.toUpperCase(),
    change: { name: '太郎' },
    now: NOW,
  });
  assert.equal(result.ok, true);
  assert.equal(result.changed, true);
});

test('編集できる項目は4つ。整えた文字は、表示と同じ形になる', () => {
  assert.deepEqual([...PROFILE_FIELDS], ['name', 'about', 'website', 'lud16']);
  assert.equal(cleanProfileField('name', '  Ta\u0007ro  '), 'Ta ro');
  assert.equal(cleanProfileField('website', ' https://a.example.test/ '), 'https://a.example.test/');
  assert.equal(cleanProfileField('about', 'a\r\nb\u0007'), 'a\nb');
  assert.equal(cleanProfileField('nip05', 'x'), '');
});
