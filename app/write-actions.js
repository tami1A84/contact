// 連絡先とリストへの書き込みの操作（画面のボタンから呼ぶ）。
// シートは store の write で開く（組み直すたびに、状態から出す）。
// 押した処理の中で Face ID の準備を始め（passkey.unlockForWrite）、そのあとで最新を読んで書く（write.js）。
// 送る前に画面へ反映し（楽観的な更新）、失敗したら元に戻して理由を出す。成功したら、リレーから読み直す。
import { getState, knownPeople, setState } from './store.js';
import { backIsHistory, goBack, replaceHash } from './history.js';
import { reasonText, writeChange } from './write.js';
import { newListId } from './list-write.js';
import { cleanProfileField, PROFILE_FIELDS } from './profile-write.js';
import { rememberDeletedList } from './list-local.js';
import { relaysFor } from './relay-list.js';
import { queryRelays } from './relay.js';
import { publishEvent } from './publish.js';
import * as passkey from './passkey.js';
import { syncAccount } from './sync.js';
import { npubFromHex } from './bech32.js';
import { cleanLine } from './format.js';
import { personKeyFrom } from './person-key.js';
import { startScan, stopScan } from './qr-scan.js';
import { MAX_COMMENT_CHARS, choosePaymentPath, parseSatsInput, sendZap, zapFailureText } from './zap.js';
import { checkWalletConnection, parseNwcUri, payInvoiceWithNwc } from './nwc.js';
import { payWithWebln, weblnAvailable } from './webln.js';
import { forgetNwcUri, loadNwcUri, saveNwcUri } from './nwc-store.js';
import { copyText } from './share.js';
import { fetchInbox, messageProblem, sendDirectMessage } from './dm.js';

const PUBLIC_NOTICE_KEY = 'contacts.public-notice-shown';
// scan は、カメラで読むときの状態（null、starting、scanning、denied、unavailable、failed）。カメラは qr-scan.js が持つ
const CLOSED = Object.freeze({ sheet: null, pubkey: null, listId: null, notice: '', shrink: null, scan: null, fromLink: false, zap: null, nwcNotice: '', dm: null });
const TEXT = Object.freeze({
  badPerson: 'Nostr ID（npub1…）か、公開鍵（64文字の16進数）を入れてください',
  needName: 'リストの名前を入れてください',
  alreadyIn: 'この人は、すでに連絡先に入っています',
  notIn: 'この人は、連絡先に入っていません',
  listAlready: 'この人は、すでにこのリストに入っています',
  listNotIn: 'この人は、このリストに入っていません',
  sameName: '名前は変わりません',
  notNostrId: 'このQRコードは、Nostr ID ではありませんでした。Nostr ID のQRコードを、枠に入れてください',
  noLightning: 'この人は、ライトニングアドレスを載せていないので、Zap できません',
  copied: 'コピーしました。外のウォレットに貼り付けて、払ってください',
  copyFailed: 'コピーできませんでした。請求書を長押しして、コピーしてください',
  nwcBad: '接続情報の形が違います。ウォレットの「接続」の文字列（nostr+walletconnect:// で始まるもの）を、そのまま入れてください',
  nwcNoReply: 'ウォレットから返事がありませんでした。接続情報を確かめて、もう一度保存してください',
  nwcRefused: 'ウォレットが接続を断りました。接続情報を確かめて、もう一度保存してください',
  nwcUnreachable: 'ウォレットのリレーに届きませんでした。通信を確かめて、もう一度保存してください',
  nwcSaveFailed: 'この端末に保存できませんでした。保存の空きを作ってから、もう一度お試しください',
  nwcForgotten: 'この端末からウォレットの接続を外しました',
  dmNoInbox: 'この相手はまだ受け取りの設定をしていません',
  dmLookupFailed: '相手の受け取りの設定を読めませんでした。通信を確かめて、開き直してください',
  dmTooLong: 'メッセージが長すぎます。短くしてください',
  dmFailed: '送信できませんでした。もう一度お試しください',
  dmCancelled: 'Face ID の確認が取り消されたので、送っていません',
  dmSentNoOwnInbox: '送りました。ご自身の受信用のリレーがないので、メッセージのアプリにはこの会話が出ません',
  dmSentSelfFailed: '送りました。ご自身の受信用のリレーに届かなかったので、メッセージのアプリにはこの会話が出ないことがあります',
});

// 入力欄の文字。公開される情報なので状態には入れず、入力のたびに覚えるだけ（入力のたびに組み直さない）
let draft = '';
// マイカードの編集：開いたときの値（変えたところだけを送るため）と、入力中の値
let profileStart = {};
let profileDraft = {};
// 人数が大きく減るとき、確認のあとに送り直す関数
let retry = null;
// Zap の金額（sats）とひとこと、ウォレットの接続情報の入力（どれも、入力のたびに覚えるだけ）
let zapAmount = '';
let zapComment = '';
let nwcDraft = '';
// 送りの番号。閉じたり、新しく送ったりしたら進め、古い送りの結果は画面に出さない
let zapRun = 0;
// メッセージの本文（入力のたびに覚えるだけ）と、送り・読み込みの番号（閉じたら進め、古い結果は画面に出さない）
let dmText = '';
let dmRun = 0;
// ウォレットの確かめの番号。閉じたり、開き直したりしたら進め、古い確かめの結果は保存しない
let walletRun = 0;
let profileEditing = false; // マイカードの編集のページを開いている（#/me/edit。離れたら閉じる）
const PROFILE_EDIT_HASH = '#/me/edit';
const PROFILE_HOME_HASH = '#/me';

export const draftText = () => draft;
export function setDraft(text) {
  draft = String(text ?? '');
}

export const profileText = (key) => profileDraft[key] ?? '';
export function setProfileField(key, text) {
  profileDraft = { ...profileDraft, [key]: String(text ?? '') };
}

const writeNow = () => getState().write;
const patchWrite = (patch) => setState({ write: { ...getState().write, ...patch } });

// 「連絡先は公開されます」は、最初に連絡先を追加するときに1度だけ伝える（flow.contacts-write）
export function publicNoticeNeeded() {
  try {
    return localStorage.getItem(PUBLIC_NOTICE_KEY) === null;
  } catch {
    return true;
  }
}
function rememberPublicNotice() {
  try {
    localStorage.setItem(PUBLIC_NOTICE_KEY, '1');
  } catch {
    // 保存できなくても、次の追加で出すだけ
  }
}

export function openAdd(pubkey = null) {
  draft = '';
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'add', pubkey });
}
// 追加のリンク（#/add/…）から開く。Nostr ID を入れた追加の画面。書き込みは、「追加」を押したときだけ
export function openAddFromLink(text) {
  draft = String(text ?? '');
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'add', pubkey: null, fromLink: true });
}
export function openMenu(pubkey) {
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'menu', pubkey });
}
export function openLists(pubkey) {
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'lists', pubkey });
}
export function openRemove(pubkey) {
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'remove', pubkey });
}
// マイカードの「QRコード」（Nostr ID のQR。読み取るだけで、書き込みはない）
export function openMyQr() {
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'myQr' });
}
export function openNewList() {
  draft = '';
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'newList' });
}

// リストの名前を変える。開くときは、今の名前を入れておく（公開リストだけ）
export function openRename(d) {
  const list = getState().lists.find((l) => l.d === d && !l.isPrivate);
  if (!list) return;
  draft = list.title;
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'rename', listId: d });
}

// 閉じる。送信中の書き込みは、閉じても続けて送る（結果は、次に開いたシートには出さない）
export function closeWrite() {
  draft = '';
  profileStart = {};
  profileDraft = {};
  retry = null;
  zapAmount = '';
  zapComment = '';
  nwcDraft = '';
  zapRun += 1;
  dmText = '';
  dmRun += 1;
  walletRun += 1;
  stopScan();
  const current = writeNow();
  if (current.sheet === null && current.shrink === null && current.notice === '' && current.scan === null) return;
  patchWrite({ ...CLOSED });
}

export function cancelShrink() {
  retry = null;
  patchWrite({ shrink: null });
}

// 人数の確認のあとに、同じ書き込みを確認済みとして送る
export function confirmShrink() {
  const next = retry;
  retry = null;
  patchWrite({ shrink: null });
  next?.();
}

// 入力欄のカメラで、QRコードを読み始める。カメラの許可は、押した処理の中で求める（startScan の中）
export async function openScan() {
  const current = writeNow();
  if (current.scan === 'starting' || current.scan === 'scanning' || current.pending) return;
  patchWrite({ scan: 'starting', notice: '' });
  try {
    if (await startScan(scanned)) patchWrite({ scan: 'scanning' });
  } catch (error) {
    patchWrite({ scan: error?.reason ?? 'failed' });
  }
}

// 読み取りをやめる（入力欄に戻る）
export function cancelScan() {
  stopScan();
  if (writeNow().scan !== null) patchWrite({ scan: null });
}

// 読めた文字。Nostr ID（npub、nostr:npub、16進数）なら、入力欄に入れて読み取りを止める（追加は、押したときだけ）。
// 違うものなら、そのことを伝えて読み続ける（伝えるのは、初めの1回だけ）
function scanned(text) {
  const pubkey = personKeyFrom(text);
  if (pubkey === null) {
    if (writeNow().notice === '') patchWrite({ notice: TEXT.notNostrId });
    return;
  }
  draft = npubFromHex(pubkey);
  stopScan();
  patchWrite({ scan: null, notice: '' });
}

// 別のアプリに切り替えたり、画面を隠したりしたら、読み取りを止める（カメラを切る）
document.addEventListener('visibilitychange', () => {
  if (document.hidden && writeNow().scan !== null) cancelScan();
});

// 連絡先（kind:3）の書き込みで、「すでに一覧がある」と見なすか。
// 読み終わって0人のときだけ、最初の一覧を作れる。それ以外は、読み直して見つからなければ書かない。
function contactsExpectExisting() {
  const { contacts, sync } = getState();
  return !(sync.status === 'done' && contacts.length === 0);
}

// 押した処理の中で呼ぶ。WebAuthn を開くのを、リレーを読む前に始める（Safari は操作の外で開けないことがあるため）。
// 失敗は、署名の段階で理由として伝える。
function unlockSafely() {
  let unlocked;
  try {
    unlocked = passkey.unlockForWrite();
  } catch (error) {
    unlocked = Promise.reject(error);
  }
  unlocked.catch(() => {});
  return unlocked;
}

function liveDeps(unlocked) {
  return {
    route: (pubkey) => relaysFor(pubkey),
    query: (urls, filters) => queryRelays(urls, filters),
    sign: (template) => unlocked.then(() => passkey.signWithCurrentKey(template)),
    publish: (event, urls) => publishEvent(event, urls),
    now: () => Math.floor(Date.now() / 1000),
  };
}

// 1件の書き込みを始める。apply で画面に先に反映し、失敗・変わらないときは undo で戻す。
// 人数が大きく減るときは、書かずに人数を出して確認する（retry で送り直す）。
function commit({ pending, request, label, apply, undo, noChange, onSaved, onUnchanged = null }) {
  const me = getState().me?.pubkey ?? '';

  const settle = (result) => {
    patchWrite({ pending: null });
    if (result.ok && result.changed) {
      onSaved();
      return;
    }
    undo();
    if (result.ok) {
      // 変えたところがなかった（ほかの端末と同じ値だった）。onUnchanged があれば、その後の手順に進む。なければ、変えたところがない、と知らせる
      if (onUnchanged) onUnchanged();
      else patchWrite({ notice: noChange });
      return;
    }
    if (result.reason === 'shrinks') {
      // 送り直すときも、押した処理の中で Face ID の準備をする（前の準備は、時間が経つと切れている）
      retry = () => attempt({ confirmed: true }, unlockSafely());
      patchWrite({ shrink: { label, before: result.before, after: result.after } });
      return;
    }
    patchWrite({ notice: reasonText(result) });
  };

  const attempt = (extra, unlocked) => {
    patchWrite({ pending, notice: '', shrink: null });
    apply();
    writeChange({ ...request, ...extra, me }, liveDeps(unlocked)).then(settle, () => settle({ ok: false, reason: 'failed' }));
  };

  attempt({}, unlockSafely());
}

// 連絡先に追加：カードから（相手が決まっている）、または入力欄の Nostr ID から
export function submitAdd() {
  // 読み取りの最中に押したら、読み取りを止めてから（カメラを切ってから）送る
  cancelScan();
  const pubkey = writeNow().pubkey ?? personKeyFrom(draft);
  if (!pubkey) {
    patchWrite({ notice: TEXT.badPerson });
    return;
  }
  addPerson(pubkey);
}

function addPerson(pubkey) {
  const { me, contacts } = getState();
  if (!me) return;
  if (pubkey === me.pubkey) {
    patchWrite({ notice: reasonText({ reason: 'self' }) });
    return;
  }
  if (contacts.some((p) => p.pubkey === pubkey)) {
    patchWrite({ notice: TEXT.alreadyIn });
    return;
  }
  commit({
    pending: { kind: 'contact', pubkey },
    request: { type: 'follow', change: { add: pubkey }, expectExisting: contactsExpectExisting() },
    label: '連絡先',
    apply: () => setState({ contacts: [...getState().contacts, { pubkey }] }),
    undo: () => setState({ contacts: getState().contacts.filter((p) => p.pubkey !== pubkey) }),
    noChange: TEXT.alreadyIn,
    onSaved: () => {
      rememberPublicNotice();
      closeWrite();
      syncAccount();
    },
  });
}

// 連絡先から削除：開いているシートの相手を、1人だけ外す（一括の削除はしない）
export function removePerson() {
  const { pubkey } = writeNow();
  const { contacts, me } = getState();
  if (!me || !pubkey) return;
  const removed = contacts.find((p) => p.pubkey === pubkey);
  if (!removed) {
    patchWrite({ notice: TEXT.notIn });
    return;
  }
  commit({
    pending: { kind: 'contact', pubkey },
    request: { type: 'follow', change: { remove: pubkey }, expectExisting: true },
    label: '連絡先',
    apply: () => setState({ contacts: getState().contacts.filter((p) => p.pubkey !== pubkey) }),
    undo: () => {
      if (!getState().contacts.some((p) => p.pubkey === pubkey)) setState({ contacts: [...getState().contacts, removed] });
    },
    noChange: TEXT.notIn,
    onSaved: () => {
      closeWrite();
      // カードは、連絡先とリストの中の人だけ開ける。外した人は、もう開けないので、一覧へ戻す（履歴は増やさない）
      replaceHash('#/contacts', 'none');
      syncAccount();
    },
  });
}

// リストの中の人を、画面の上で入れ替える（楽観的な更新と、戻すとき）
function setMember(d, pubkey, inList) {
  setState({
    lists: getState().lists.map((list) => {
      if (list.d !== d || !list.pubkeys) return list;
      const has = list.pubkeys.includes(pubkey);
      if (has === inList) return list;
      return { ...list, pubkeys: inList ? [...list.pubkeys, pubkey] : list.pubkeys.filter((key) => key !== pubkey) };
    }),
  });
}

// リストに入れる・外す（切り替え）。シートは開いたまま、続けて切り替えられる
export function toggleListMembership(d, pubkey) {
  const list = getState().lists.find((l) => l.d === d);
  if (!list || !list.pubkeys) return;
  const on = list.pubkeys.includes(pubkey);
  commit({
    pending: { kind: 'list', d },
    request: { type: 'list', change: on ? { d, remove: pubkey } : { d, add: pubkey }, expectExisting: true },
    label: `リスト「${list.title}」の人`,
    apply: () => setMember(d, pubkey, !on),
    undo: () => setMember(d, pubkey, on),
    noChange: on ? TEXT.listNotIn : TEXT.listAlready,
    onSaved: () => syncAccount(),
  });
}

// リストを作る（名前だけ。「自分だけ」は作らない：オーナーの指示）
export function submitNewList() {
  const title = cleanLine(draft, 80);
  if (!title) {
    patchWrite({ notice: TEXT.needName });
    return;
  }
  const d = newListId();
  commit({
    pending: { kind: 'new' },
    request: { type: 'list', change: { d, title }, expectExisting: false },
    label: 'リスト',
    apply: () => setState({ lists: [...getState().lists, { d, title, isPrivate: false, pubkeys: [] }] }),
    undo: () => setState({ lists: getState().lists.filter((list) => list.d !== d) }),
    noChange: '',
    onSaved: () => {
      closeWrite();
      syncAccount();
    },
  });
}

// リストの名前を変える（名前だけ。中の人はそのまま残す）。名前が同じなら、送らずに伝える
export function submitRename() {
  const { listId } = writeNow();
  const list = getState().lists.find((l) => l.d === listId && !l.isPrivate);
  if (!list) {
    patchWrite({ notice: reasonText({ reason: 'bad-id' }) });
    return;
  }
  const title = cleanLine(draft, 80);
  if (!title) {
    patchWrite({ notice: TEXT.needName });
    return;
  }
  if (title === list.title) {
    patchWrite({ notice: TEXT.sameName });
    return;
  }
  const { d } = list;
  const before = list.title;
  const setTitle = (name) => setState({ lists: getState().lists.map((l) => (l.d === d ? { ...l, title: name } : l)) });
  commit({
    pending: { kind: 'rename', d },
    request: { type: 'list', change: { d, title }, expectExisting: true },
    label: 'リスト',
    apply: () => setTitle(title),
    undo: () => setTitle(before),
    noChange: TEXT.sameName,
    onSaved: () => {
      closeWrite();
      syncAccount();
    },
  });
}

// リストを消す：確認のシートを開く（消せるのは、今の公開リストだけ）
export function openDeleteList(d) {
  const list = getState().lists.find((l) => l.d === d && !l.isPrivate);
  if (!list) return;
  retry = null;
  patchWrite({ ...CLOSED, sheet: 'deleteList', listId: d });
}

// リストを消す。送って1つでも受け付けられたら、画面から外し、この端末でも読み直しても出さない。
// 送るまでは画面に残す（シートに名前を出し続けるため）
export function submitDeleteList() {
  const { listId } = writeNow();
  const list = getState().lists.find((l) => l.d === listId && !l.isPrivate);
  if (!list) {
    patchWrite({ notice: reasonText({ reason: 'bad-id' }) });
    return;
  }
  const { d } = list;
  commit({
    pending: { kind: 'delete', d },
    request: { type: 'list-delete', change: { d }, expectExisting: true },
    label: 'リスト',
    apply: () => {},
    undo: () => {},
    noChange: '',
    onSaved: () => {
      const { me } = getState();
      if (me) rememberDeletedList(me.pubkey, d);
      setState({ lists: getState().lists.filter((l) => l.d !== d) });
      closeWrite();
      syncAccount();
    },
  });
}

// マイカードを編集する：ご自身のマイカード（kind:0）があるときだけ開く。開いたときの値を覚え、変えた項目だけを送る
export function openProfileEdit() {
  const { me, cardOf } = getState();
  if (!me || cardOf !== me.pubkey) return;
  profileStart = Object.fromEntries(PROFILE_FIELDS.map((key) => [key, me[key] ?? '']));
  profileDraft = { ...profileStart };
  retry = null;
  nwcDraft = '';
  walletRun += 1;
  patchWrite({ ...CLOSED });
  // 組み直し（同期）で中身を捨てないように、印は画面を組んだあとに付ける
  profileEditing = true;
  // 編集は、下から出るシートではなく、ひとつの画面で開く（#/me/edit）。履歴に入るので、戻ると、マイカードに戻る
  location.hash = PROFILE_EDIT_HASH;
}

// 保存（マイカードの編集のページの、ひとつだけの保存）。開いたときと違う項目だけを送る。知らない項目（写真・確認済みアドレスなど）は、書き込みの中でそのまま残る。
// ウォレットの接続情報が入っていれば、保存のときにウォレットに問い合わせ、返事があったときだけこの端末に保存して閉じる。
// マイカードの変更は、ウォレットの結果に関係なく残る
export function submitProfile() {
  const { me } = getState();
  if (!me) return;
  const wallet = nwcDraft.trim();
  // 形が違う接続情報は、何も送らずに直してもらう（マイカードの変更も送らない）
  if (wallet !== '' && !parseNwcUri(wallet)) {
    patchWrite({ nwcNotice: TEXT.nwcBad });
    return;
  }
  const change = {};
  for (const key of PROFILE_FIELDS) {
    if (profileDraft[key] !== profileStart[key]) change[key] = profileDraft[key];
  }
  if (Object.keys(change).length === 0) {
    if (wallet === '') patchWrite({ notice: reasonText({ reason: 'nothing-to-change' }) });
    else checkWallet(me.pubkey, wallet);
    return;
  }
  const before = me;
  commit({
    pending: { kind: 'profile' },
    request: { type: 'profile', change },
    label: 'マイカード',
    apply: () => setState({ me: withProfile(getState().me, change) }),
    undo: () => setState({ me: before }),
    noChange: reasonText({ reason: 'nothing-to-change' }),
    onSaved: () => afterProfileSaved(me.pubkey),
    onUnchanged: () => {
      if (nwcDraft.trim() === '') patchWrite({ notice: reasonText({ reason: 'nothing-to-change' }) });
      else afterProfileSaved(me.pubkey);
    },
  });
}

// マイカードが保存できたあと。ウォレットの入力がなければ、マイカードに戻る。あれば、ウォレットを確かめるまで、ページは開いたままにする
function afterProfileSaved(pubkey) {
  const wallet = nwcDraft.trim();
  if (wallet === '') {
    leaveProfileEdit();
    syncAccount();
    return;
  }
  // 保存できた項目は、もう送らない（次の保存は、ウォレットだけを確かめる）
  profileStart = { ...profileDraft };
  syncAccount();
  checkWallet(pubkey, wallet);
}

// ウォレットに問い合わせる（get_info）。返事があったときだけ、この端末に保存して閉じる。返事がなければ保存せず、入れた文字は残す
function checkWallet(pubkey, uri) {
  const run = walletRun;
  patchWrite({ pending: { kind: 'wallet', run }, nwcNotice: '' });
  checkWalletConnection({ uri }).then(
    () => finishWalletCheck(run, pubkey, uri, null),
    (error) => finishWalletCheck(run, pubkey, uri, error),
  );
}

function finishWalletCheck(run, pubkey, uri, error) {
  // 送信中の印は、確かめた本人が外す（閉じたあとでも外れるように、先に外す）
  const busy = writeNow().pending;
  if (busy?.kind === 'wallet' && busy.run === run) patchWrite({ pending: null });
  // 確かめている間に閉じた（または開き直した）ときは、保存しない（閉じたのは、やめたのと同じ）
  if (run !== walletRun) return;
  if (error) {
    patchWrite({ nwcNotice: walletFailureText(error) });
    return;
  }
  try {
    saveNwcUri(pubkey, uri);
  } catch (saveError) {
    patchWrite({ nwcNotice: saveError?.code === 'save-failed' ? TEXT.nwcSaveFailed : TEXT.nwcBad });
    return;
  }
  leaveProfileEdit();
}

// 確かめられなかったときの知らせ。返事がない、時間切れ、読めない返事は、どれも「返事がなかった」として扱う
function walletFailureText(error) {
  switch (error?.code) {
    case 'wallet-error':
      return TEXT.nwcRefused;
    case 'relay-unreachable':
      return TEXT.nwcUnreachable;
    case 'invalid-uri':
      return TEXT.nwcBad;
    default:
      return TEXT.nwcNoReply;
  }
}

// 画面に先に出す形（保存して読み直すと、リレーの中身になる）。空にした項目は、外す
function withProfile(me, change) {
  const next = { ...me };
  for (const [key, text] of Object.entries(change)) {
    const value = cleanProfileField(key, text);
    if (value) next[key] = value;
    else delete next[key];
  }
  return next;
}

// Zap（連絡先カードの ₿ から）。金額とひとこと入れて送る（金額に既定の値はない）。送るたびに Face ID で確認する（オーナーの決定、2026-12-20）
export function openZap(pubkey) {
  if (!getState().me || !pubkey) return;
  zapAmount = '';
  zapComment = '';
  zapRun += 1;
  patchWrite({ ...CLOSED, sheet: 'zap', pubkey, zap: { sats: null, sending: false, invoice: '' } });
}

// 金額（sats）は、入力のたびに覚えるだけ（組み直さない）。送るときに数にして確かめる
export const zapAmountText = () => zapAmount;
export function setZapAmount(text) {
  zapAmount = String(text ?? '');
}

// ひとことは、入力のたびに覚えるだけ（組み直さない）。上限の文字数で切る（依頼の内容は、受け取った人の記録に残る）
export const zapCommentText = () => zapComment;
export function setZapComment(text) {
  zapComment = Array.from(String(text ?? '')).slice(0, MAX_COMMENT_CHARS).join('');
}

// 送る。押した処理の中で Face ID の準備を始める。送るたびに確認するので、前の確認の60秒のキャッシュは先に消す
export function submitZap() {
  const { me } = getState();
  const current = writeNow();
  if (!me || current.sheet !== 'zap' || current.zap.sending || current.zap.invoice) return;
  const lud16 = cleanLine(knownPeople(getState()).get(current.pubkey)?.lud16, 254);
  if (!lud16) {
    patchWrite({ notice: TEXT.noLightning });
    return;
  }
  // 金額は、Face ID の前に確かめる。数でなければ、送らずに 'amount' を返す（文は出さず、金額の欄へ戻す。画面は write-sheets.js）
  let sats;
  try {
    sats = parseSatsInput(zapAmount);
  } catch {
    return 'amount';
  }
  const run = ++zapRun;
  const nwcUri = loadNwcUri(me.pubkey);
  const path = choosePaymentPath({ hasNwc: nwcUri !== null, hasWebln: weblnAvailable() });
  passkey.clearKeyCache();
  const unlocked = unlockSafely();
  patchWrite({ zap: { ...current.zap, sats, sending: true }, notice: '' });
  payZap({
    recipient: current.pubkey,
    lud16,
    sats,
    comment: zapComment,
    sender: me.pubkey,
    path,
    nwcUri,
    unlocked,
  }).then(
    (result) => {
      if (run !== zapRun) return;
      // 払えたら、シートを閉じる（「送りました」の画面は出さない。オーナーの指示、2026-12-21 18:09 JST）
      if (result.paid) {
        closeWrite();
        return;
      }
      patchWrite({ zap: { ...writeNow().zap, sending: false, invoice: result.invoice } });
    },
    (error) => {
      if (run !== zapRun) return;
      patchWrite({ zap: { ...writeNow().zap, sending: false }, notice: zapFailureText(error) });
    },
  );
}

// 送りの本体。受け取る人の読み先（取れなければ yabu.me）をリレーに入れ、依頼に署名し、請求書を払う。
// 払い方は path（nwc・webln・invoice）。invoice のときは払わず、請求書を返す（外のウォレットで払う）。
async function payZap({ recipient, lud16, sats, comment, sender, path, nwcUri, unlocked }) {
  const route = await relaysFor(recipient);
  const pay =
    path === 'invoice' ? null : (invoice) => (path === 'nwc' ? payInvoiceWithNwc({ uri: nwcUri, invoice }) : payWithWebln(invoice));
  return sendZap({
    recipientLud16: lud16,
    recipientPubkey: recipient,
    senderPubkey: sender,
    sats,
    comment,
    relays: route.read,
    signEvent: (template) => unlocked.then(() => passkey.signWithCurrentKey(template)),
    pay,
  });
}

// 連絡先カードのメッセージ（issue #20）。シートを開き、相手の受信用のリレー（kind:10050）を読む（読むだけ）。
// 受信用のリレーがない人には送らない（「メッセージ」の flow.relays と同じ）
export function openMessage(pubkey) {
  if (!getState().me || !pubkey) return;
  dmText = '';
  const run = ++dmRun;
  patchWrite({ ...CLOSED, sheet: 'message', pubkey, dm: { inbox: 'loading', sending: false } });
  fetchInbox(pubkey, { query: queryRelays }).then(
    (relays) => {
      if (run !== dmRun) return;
      const inbox = relays.length ? 'ok' : 'none';
      patchWrite({ dm: { ...writeNow().dm, inbox }, notice: inbox === 'none' ? TEXT.dmNoInbox : '' });
    },
    () => {
      if (run !== dmRun) return;
      patchWrite({ dm: { ...writeNow().dm, inbox: 'none' }, notice: TEXT.dmLookupFailed });
    },
  );
}

export const messageText = () => dmText;
export function setMessageText(text) {
  dmText = String(text ?? '');
}

// 送る。送るたびに Face ID で確認する（Zap と同じ。前の確認の60秒のキャッシュは先に消す）。
// 送れたらシートを閉じる。送れなかったら本文を残して1文を出す（自動では送り直さない）
export function submitMessage() {
  const { me } = getState();
  const current = writeNow();
  if (!me || current.sheet !== 'message' || current.dm?.sending || current.dm?.sent || current.dm?.inbox !== 'ok') return;
  const problem = messageProblem(dmText);
  if (problem === 'empty') return 'empty';
  if (problem === 'too-long') {
    patchWrite({ notice: TEXT.dmTooLong });
    return;
  }
  const run = ++dmRun;
  const text = dmText;
  passkey.clearKeyCache();
  const unlocked = unlockSafely();
  patchWrite({ dm: { ...current.dm, sending: true }, notice: '' });
  sendDirectMessage({
    me: me.pubkey,
    peer: current.pubkey,
    text,
    deps: {
      query: queryRelays,
      publish: publishEvent,
      encryptForMe: (peer, plaintext) => unlocked.then(() => passkey.encryptWithCurrentKey(peer, plaintext)),
      signAsMe: (template) => unlocked.then(() => passkey.signWithCurrentKey(template)),
    },
  }).then(
    (result) => {
      if (run !== dmRun) return;
      if (result.status === 'sent') {
        // 自分宛ても届いたら閉じる。届かなかったときは、メッセージのアプリに出ないことを伝える（本文は消す）
        if (result.selfCopy === 'sent') {
          closeWrite();
          return;
        }
        dmText = '';
        patchWrite({
          dm: { ...writeNow().dm, sending: false, sent: true },
          notice: result.selfCopy === 'no-inbox' ? TEXT.dmSentNoOwnInbox : TEXT.dmSentSelfFailed,
        });
        return;
      }
      const noInbox = result.status === 'no-inbox';
      patchWrite({
        dm: { ...writeNow().dm, sending: false, inbox: noInbox ? 'none' : 'ok' },
        notice: noInbox ? TEXT.dmNoInbox : TEXT.dmFailed,
      });
    },
    (error) => {
      if (run !== dmRun) return;
      const cancelled = error?.name === 'NotAllowedError' || error?.name === 'AbortError';
      patchWrite({ dm: { ...writeNow().dm, sending: false }, notice: cancelled ? TEXT.dmCancelled : TEXT.dmFailed });
    },
  );
}

export async function copyInvoice() {
  const invoice = writeNow().zap?.invoice;
  if (!invoice) return;
  const outcome = await copyText(invoice);
  patchWrite({ notice: outcome === 'copied' ? TEXT.copied : TEXT.copyFailed });
}

// ウォレット（NWC）の接続。マイカードの編集の中で入れる。保存のときに確かめて、この端末に保存する（リレーにもマイカードにも出さない）
export const nwcText = () => nwcDraft;
export function setNwcDraft(text) {
  nwcDraft = String(text ?? '');
}

export function forgetNwc() {
  const { me } = getState();
  if (!me) return;
  forgetNwcUri(me.pubkey);
  nwcDraft = '';
  patchWrite({ nwcNotice: TEXT.nwcForgotten });
}

// 画面を離れたら、開いているシートを閉じる（左スワイプで戻ったときに、前の画面のシートが残らないように）。
// main.js の hashchange から呼ぶ。アプリが自分で置き換えたとき（ログインのあと、追加のリンクを開いたあと）は呼ばない
export function closeSheetOnLeave() {
  if (writeNow().sheet !== null) closeWrite();
}

// 画面を組むたびに呼ぶ。マイカードの編集のページから離れていたら、編集の中身を捨てる（置き換えで離れたときも捨てる）
export function syncProfileEdit(route) {
  if (profileEditing && route.name !== 'profileEdit') resetProfileEdit();
}

// マイカードの編集のページを開いているか（#/me/edit は、開いたときの続きでだけ出す）
export function profileEditOpen() {
  return profileEditing;
}

// マイカードの編集のページを閉じる（やめる・戻る・保存できたとき）。開いていなければ何もしない（終わった保存や確かめが、別の画面を動かさないように）。
// 履歴が戻れるときは戻る（組み直しで中身を捨てる）。戻れないときは、ここで捨てて、マイカードに置き換える
export function leaveProfileEdit() {
  if (!profileEditing) return;
  walletRun += 1; // 確かめている途中なら、その結果は保存しない（閉じたのは、やめたのと同じ）
  if (backIsHistory()) {
    goBack(PROFILE_HOME_HASH);
    return;
  }
  resetProfileEdit();
  replaceHash(PROFILE_HOME_HASH, 'back');
}

// 編集の中身を捨てる。確かめの途中なら、その結果は保存しない（walletRun を進める）
function resetProfileEdit() {
  profileEditing = false;
  profileStart = {};
  profileDraft = {};
  retry = null;
  nwcDraft = '';
  walletRun += 1;
}
