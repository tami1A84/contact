// 連絡先（kind:3）、リスト（kind:30000）、リストの削除の依頼（kind:5）、マイカード（kind:0）の書き込み（flow.contacts-write）。
// 送る直前に、ご自身の書き込み用リレー（kind:10002 の write）と yabu.me から最新を取り直し、
// いちばん新しいものに差分だけを当てる。署名の結果を確かめてから送り、1つでも受け付けたら成功にする。
// 読み・署名・送信は deps で受け取る（テストでは差し替える）。このファイルは、鍵にもネットワークにも直接は触れない。
import { isHex64, isValidEvent, newest } from './events.js';
import { LIST_KIND } from './read-model.js';
import { CONTACTS_KIND, planFollowWrite, planListDelete, planListWrite } from './list-write.js';
import { PROFILE_KIND, planProfileWrite } from './profile-write.js';
import { ownReadUrls, writeUrls } from './relay-list.js';

// 画面に出す理由（オーナーの指定：インデクサーには書かない。読むときは、相手の一覧に従う）
export const TEXT = Object.freeze({
  'no-account': 'アカウントに入ってから、もう一度お試しください',
  'no-read': 'リレーから最新を読めなかったので、書き込みませんでした。少し待ってから、もう一度お試しください',
  'no-latest': 'リレーに今の一覧が見つからなかったので、書き込みませんでした。開き直してから、もう一度お試しください',
  'bad-key': '公開鍵の形ではありません',
  'bad-id': 'リストの場所が分かりません',
  'no-profile': 'リレーにマイカードが見つからなかったので、書き込みませんでした。開き直してから、もう一度お試しください',
  'bad-profile': 'マイカードの中身を読めなかったので、書き込みませんでした。開き直してから、もう一度お試しください',
  'bad-field': '入れた内容に、形の違う項目があります',
  'bad-title': 'リストの名前を入れてください',
  self: 'ご自分は、連絡先に入れられません',
  'too-many': 'これ以上は入れられません（5000人まで）',
  private: 'この一覧は、今は変えられません',
  'wrong-event': '一覧を読み違えたので、書き込みませんでした。開き直してください',
  'wrong-list': '一覧を読み違えたので、書き込みませんでした。開き直してください',
  'nothing-to-remove': 'この人は入っていません',
  'nothing-to-change': '変わるところがありません',
  'sign-cancelled': 'Face IDの確認が取り消されました',
  'sign-failed': 'Face IDで確認できませんでした。もう一度お試しください',
  'bad-signature': '送る内容を確かめられなかったので、送りませんでした',
  rejected: 'どのリレーも受け付けませんでした。少し待ってから、もう一度お試しください',
  failed: '書き込めませんでした。もう一度お試しください',
});

export function reasonText(result) {
  if (result?.reason === 'signer') return result.text;
  return TEXT[result?.reason] ?? TEXT.failed;
}

// 書き込みと読みに使うリレーの決め方は relay-list.js にある（writeUrls・ownReadUrls）。ここからも出す（テストと呼び出し元のため）。
export { writeUrls };

const fail = (reason, extra = {}) => ({ ok: false, reason, ...extra });
const isCancel = (error) => error?.name === 'NotAllowedError' || error?.name === 'AbortError';

// 読んだイベントが、この書き込みの元になるものか（作者と種類、リストなら d タグ）
function isBase(event, { type, author, d }) {
  if (event?.pubkey !== author) return false;
  if (type === 'follow') return event.kind === CONTACTS_KIND;
  if (type === 'profile') return event.kind === PROFILE_KIND;
  return event.kind === LIST_KIND && event.tags.find((tag) => tag[0] === 'd')?.[1] === d;
}

// 読むときの条件（種類と作者、リストなら d）。リストの削除は、消すリストを読んでから決める
function filterFor(type, author, d) {
  if (isListType(type)) return { kinds: [LIST_KIND], authors: [author], '#d': [d] };
  if (type === 'profile') return { kinds: [PROFILE_KIND], authors: [author] };
  return { kinds: [CONTACTS_KIND], authors: [author] };
}

function isListType(type) {
  return type === 'list' || type === 'list-delete';
}

function planFor(type, input) {
  if (type === 'list') return planListWrite(input);
  if (type === 'list-delete') return planListDelete(input);
  if (type === 'profile') return planProfileWrite(input);
  return planFollowWrite(input);
}

// 署名されたものが、作った下書きと同じか（作者・種類・時刻・タグ・内容）。違えば送らない
function matchesTemplate(signed, template, author) {
  return (
    isValidEvent(signed) &&
    signed.pubkey === author &&
    signed.kind === template.kind &&
    signed.created_at === template.created_at &&
    signed.content === template.content &&
    JSON.stringify(signed.tags) === JSON.stringify(template.tags)
  );
}

// 1件の書き込み。request は { type: 'follow' | 'list', me, change, expectExisting, confirmed }。
//   expectExisting：画面が「あるはず」と見ている一覧（読み直して無ければ、書かない）。
//   confirmed：人数が大きく減ることを、画面で確認済みのとき true。
// deps は { route(pubkey), query(urls, filters), sign(template), publish(event, urls), now() }。
async function apply(request, deps) {
  const { type, change = {}, expectExisting = false, confirmed = false } = request;
  const author = typeof request.me === 'string' ? request.me.toLowerCase() : '';
  if (!isHex64(author)) return fail('no-account');
  if (isListType(type) && (typeof change.d !== 'string' || change.d === '')) return fail('bad-id');

  const route = await deps.route(author);
  const urls = writeUrls(route);
  const readUrls = type === 'profile' ? ownReadUrls(route) : urls;
  const { events, reached } = await deps.query(readUrls, [filterFor(type, author, change.d)]);
  if (reached === 0) return fail('no-read');

  const latest = newest(events.filter((event) => isBase(event, { type, author, d: change.d })));
  // マイカードが無いときは、planProfileWrite が断る（マイカードを作るのは、今回は対象外）
  if (latest === null && expectExisting && type !== 'profile') return fail('no-latest');

  const plan = planFor(type, { latest, me: author, change, now: deps.now(), confirmed });
  if (!plan.ok) return plan;
  if (!plan.changed) return { ok: true, changed: false };

  let signed;
  try {
    signed = await deps.sign(plan.template);
  } catch (error) {
    // 拡張機能か署名アプリが理由を持っているとき（signer.js）は、その文を出す
    if (error?.name === 'SignerError') return fail('signer', { text: error.message });
    return fail(isCancel(error) ? 'sign-cancelled' : 'sign-failed');
  }
  if (!matchesTemplate(signed, plan.template, author)) return fail('bad-signature');

  const result = await deps.publish(signed, urls);
  if (result.accepted.length === 0) return fail('rejected', { rejected: result.rejected });
  return { ok: true, changed: true, event: signed, accepted: result.accepted, rejected: result.rejected };
}

// 書き込みは一つずつ順に行う。同じ一覧を同時に書くと、片方の変更が消えるため（新しい方が勝つ）
let queue = Promise.resolve();

export function writeChange(request, deps) {
  const run = queue.then(() => apply(request, deps)).catch(() => fail('failed'));
  queue = run.then(
    () => {},
    () => {},
  );
  return run;
}
