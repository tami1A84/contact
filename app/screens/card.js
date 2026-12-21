// 連絡先カード（1人の詳細）とマイカード（pattern.contact-card）
// 上に並ぶアクションボタン（メッセージとノートは、いったん出さない。オーナーの決定、2026-12-21）：メッセージは、メッセージ（www.nmessage.xyz）のその人との会話を開く（issue #20。app/message-link.js）。Zap は、ライトニングアドレスのある人にアプリの中で送る（issue #21。送る画面は write-sheets.js の zapSheet）。ノートは Post でその人へのメンションを入れた新規ポストを開く（issue #23、#20。app/post-link.js）。
// 「共有」は、マイカードと連絡先カードで違う：
//   マイカードは、追加のリンク（開くと Nostr ID の追加の画面が出る。app/add-link.js）を共有シートに渡す（使えないときはコピー。app/share.js）。
//   連絡先カードは、共有シートを使わず、Nostr ID（npub）の文字列をコピーするだけ（オーナーの依頼、issue #22）。
// マイカードの「QRコード」は、Nostr ID のQRコードを開く（読むだけ）。
// Zapボタンも、ほかのボタンと同じ色にする（黄色のトークン --zap は使わない）。
import { el, icon } from '../dom.js';
import { avatar, glassCapsule, glassCircle, nav } from '../components.js';
import { cleanBody, cleanLine, displayName, httpsUrl, nip05Parts, npubOf, shortNpub } from '../format.js';
import { addLinkFor } from '../add-link.js';
import { copyText, shareOrCopy } from '../share.js';
// メッセージとノートのボタンは、いったん出さない（オーナーの決定、2026-12-21。ほかのアプリとのつながりはネイティブのアプリでないと
// うまくいかないため）。戻すときは、下の import と contactActions の2行のコメントを外す
// import { messageAction } from '../message-link.js';
// import { noteAction } from '../post-link.js';
import { openAdd, openMenu, openMyQr, openProfileEdit, openRemove, openZap } from '../write-actions.js';

// 共有の結果（コピーしました など）は、ボタンの下に重ねて短く出す（トーストは使わない。ガイド：platform.safari）。
// 並びを動かさないよう、ボタンの下に重ねる（app.css の .action__notice）
const SHARE_LABEL = '共有';
const SHARE_NOTICE = { copied: 'コピーしました', failed: 'コピーできません' };
const NOTICE_MS = 2000;
let noticeTimer = 0;

// 結果を出す。共有シートを開いたとき（shared）と、共有をやめたとき（cancelled）は、何も出さない
function showShareNotice(noticeEl, result) {
  const notice = SHARE_NOTICE[result];
  if (!notice) return;
  window.clearTimeout(noticeTimer);
  noticeEl.textContent = notice;
  noticeTimer = window.setTimeout(() => {
    noticeEl.textContent = '';
  }, NOTICE_MS);
}

// マイカードの共有。リンクは Nostr ID から作る（書き込みはしない）
async function shareMyLink(npub, noticeEl) {
  showShareNotice(noticeEl, await shareOrCopy(addLinkFor(npub)));
}

// 連絡先カードの共有。共有シートは使わず、Nostr ID（npub）の文字列をコピーするだけ（issue #22。マイカードは追加のリンク）
async function copyContactNpub(npub, noticeEl) {
  showShareNotice(noticeEl, await copyText(npub));
}

// マイカードのアクション：共有（追加のリンクを渡す）と QRコード
function myActions(npub) {
  return [
    { label: SHARE_LABEL, icon: 'share', notice: true, onClick: (noticeEl) => shareMyLink(npub, noticeEl) },
    { label: 'QRコード', icon: 'qr', onClick: () => openMyQr() },
  ];
}

// ノートのアイコンは Post のアプリアイコン（issue #23）。白黒の決まりの例外（foundation.color）。ノートを戻すときに使う
// const POST_ICON = './icons/post-icon.png';

// 連絡先カードのアクション：Zap は送る画面を開く。共有は npub をコピーする。
// メッセージ（メッセージのその人との会話を開く）とノート（Post でメンションの新規ポストを開く）は、いったん出さない（上の import を参照）
function contactActions(npub, pubkey) {
  return [
    // { label: 'メッセージ', icon: 'msg', ...messageAction(pubkey) },
    { label: 'Zap', icon: 'bitcoin', needsLightning: true, onClick: () => openZap(pubkey) },
    { label: SHARE_LABEL, icon: 'share', notice: true, onClick: (noticeEl) => copyContactNpub(npub, noticeEl) },
    // { label: 'ノート', ...noteAction(pubkey), image: POST_ICON },
  ];
}

// notice のあるアクションには、結果を出す場所を作り、onClick に渡す。
// href のあるアクションは、ほかのアプリ（メッセージ・ポスト）を開くリンク。連絡先の上で開かず、別のタブで開く（連絡先は残す。issue #20）。
// image は、アイコンの代わりに出す画像（Post のアイコン）
// 文字のラベルは出さない（オーナーの答え、2026-12-20。マイカードも連絡先カードも）。名前は aria-label で持つ
function actionItem({ label, icon: name, disabled, onClick, notice, href, image }) {
  const noticeEl = notice ? el('span', { class: 'action__notice', role: 'status' }) : null;
  const face = image ? el('img', { class: 'action__image', src: image, alt: '', width: 60, height: 60 }) : icon(name);
  const control = href
    ? el('a', { class: 'glass glass--action glass--on-media', href, target: '_blank', rel: 'noopener', 'aria-label': label }, face)
    : el(
        'button',
        {
          class: 'glass glass--action glass--on-media',
          type: 'button',
          'aria-label': label,
          'aria-disabled': disabled === undefined ? undefined : String(disabled),
          // 押せないとき（ライトニングアドレスがない Zap など）は、何もしない
          onclick: onClick && disabled !== true ? () => onClick(noticeEl) : undefined,
        },
        face,
      );
  return el('li', { class: 'action' }, control, noticeEl);
}

function textField(label, value) {
  return el(
    'div',
    { class: 'field' },
    el('span', { class: 'field__head', text: label }),
    el('span', { class: 'field__value', text: value }),
  );
}

// 自己紹介は本文として出す。中のURLは https のものだけリンクにする（HTMLとしては解釈しない）
const URL_IN_TEXT = /https:\/\/[A-Za-z0-9\-._~:/?#[\]@!$&'()*+,;=%]+/g;

function linkified(text) {
  const nodes = [];
  let last = 0;
  for (const match of text.matchAll(URL_IN_TEXT)) {
    const href = httpsUrl(match[0]);
    if (!href) continue;
    if (match.index > last) nodes.push(text.slice(last, match.index));
    nodes.push(el('a', { href, rel: 'noopener noreferrer' }, match[0]));
    last = match.index + match[0].length;
  }
  if (last < text.length) nodes.push(text.slice(last));
  return nodes;
}

function aboutField(about) {
  return el(
    'div',
    { class: 'field' },
    el('span', { class: 'field__head', text: '自己紹介' }),
    el('span', { class: 'field__value field__value--pre' }, linkified(about)),
  );
}

function linkField(label, href) {
  return el(
    'div',
    { class: 'field' },
    el('span', { class: 'field__head', text: label }),
    el('a', { class: 'field__value', href, rel: 'noopener noreferrer' }, href),
  );
}

// Nostr ID はタップでコピーし、「コピーしました」を短く出す（platform.safari）
export function copyField(label, shown, full) {
  const notice = el('span', { class: 'field__notice', role: 'status' });
  return el(
    'button',
    {
      class: 'field',
      type: 'button',
      onclick: async () => {
        try {
          await navigator.clipboard.writeText(full);
          notice.textContent = 'コピーしました';
        } catch {
          notice.textContent = 'コピーできませんでした。もう一度お試しください';
        }
        window.setTimeout(() => {
          notice.textContent = '';
        }, 2000);
      },
    },
    el('span', { class: 'field__head' }, el('span', { text: label }), notice),
    el('span', { class: 'field__value field__value--mono', text: shown }),
  );
}

function fieldsFor(state, profile, npub, isMe) {
  const fields = [copyField('Nostr ID', shortNpub(npub), npub)];
  if (profile.nip05Verified && profile.nip05) {
    fields.push(textField('確認済みアドレス', nip05Parts(profile.nip05)?.label ?? cleanLine(profile.nip05)));
  }
  const lud16 = cleanLine(profile.lud16, 254);
  if (lud16) fields.push(textField('ライトニングアドレス', lud16));
  const website = httpsUrl(profile.website);
  if (website) fields.push(linkField('ウェブサイト', website));
  const about = cleanBody(profile.about);
  if (about) fields.push(aboutField(about));
  // 「自分だけ」のリストは中身が読めないので、ここには入れない（pubkeys は null）
  const lists = state.lists.filter((list) => (list.pubkeys ?? []).includes(profile.pubkey));
  if (lists.length > 0) fields.push(textField('入っているリスト', lists.map((l) => l.title).join('、')));
  if (isMe) {
    fields.push(
      el(
        'a',
        { class: 'field', href: '#/me/keys' },
        el('span', { class: 'field__head' }, el('span', { text: '鍵とセキュリティ' }), icon('chevron', 'icon--small')),
      ),
    );
  }
  return fields;
}

function mediaImage(src) {
  const img = el('img', { src, alt: '', decoding: 'async' });
  img.referrerPolicy = 'no-referrer';
  img.addEventListener('error', () => img.remove(), { once: true });
  return img;
}

// 右上：自分のカードは「編集」（マイカードが見つかったときだけ。無い人には出さない）、他人のカードは「…」
function endControl(state, profile, isMe) {
  if (!isMe) return glassCircle({ icon: 'more', label: 'その他', onMedia: true, onClick: () => openMenu(profile.pubkey) });
  return state.cardOf === profile.pubkey ? glassCapsule({ text: '編集', onMedia: true, onClick: openProfileEdit }) : null;
}

export function cardScreen(state, { profile, isMe, backHref }) {
  const npub = npubOf(profile.pubkey);
  const address = nip05Parts(profile.nip05);
  const picture = httpsUrl(profile.picture);
  const lightning = cleanLine(profile.lud16, 254);
  // Zap は lud16 があるときだけ押せる（ガイド）。ないときは aria-disabled="true"。ノートは公開鍵の形が合わないときだけ押せない（noteAction）
  const actions = (isMe ? myActions(npub) : contactActions(npub, profile.pubkey)).map((action) => ({
    ...action,
    disabled: action.needsLightning ? !lightning : action.disabled,
  }));
  // 連絡先に入っているか（書き込みの操作を、入っているかで切り替える）
  const isContact = !isMe && state.contacts.some((person) => person.pubkey === profile.pubkey);
  return {
    bodyClass: 'screen screen--media',
    nodes: [
      el('div', { class: 'media-bg', 'aria-hidden': 'true' }, picture ? mediaImage(picture) : null),
      nav({
        start: glassCircle({ icon: 'back', label: '戻る', href: backHref, onMedia: true }),
        end: endControl(state, profile, isMe),
      }),
      el(
        'main',
        { class: 'card' },
        avatar(profile, { size: 'card', transition: true }),
        el('h1', { class: 'card__name', text: displayName(profile) }),
        address ? el('p', { class: 'card__nip05', text: address.label }) : null,
        el('ul', { class: 'actions' }, actions.map(actionItem)),
        // 連絡先に入っていない人には、主ボタンで追加する（pattern.contact-card）
        !isMe && !isContact
          ? el('button', { class: 'button button--primary', type: 'button', onclick: () => openAdd(profile.pubkey) }, '連絡先に追加')
          : null,
        el('section', { class: 'fields' }, ...fieldsFor(state, profile, npub, isMe)),
        // 連絡先に入っている人には、最後に「連絡先から削除」（確認を経てから書く）
        isContact
          ? el(
              'button',
              { class: 'button button--text button--destructive', type: 'button', onclick: () => openRemove(profile.pubkey) },
              '連絡先から削除',
            )
          : null,
      ),
    ],
  };
}
