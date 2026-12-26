// 画面の部品：アバター、上部のナビゲーション、ガラスのボタン。
import { el, icon } from './dom.js';
import { avatarTransitionName, displayName, hueFromPubkey, httpsUrl, initialOf } from './format.js';
import { goBack } from './history.js';
import { isDesktop } from './panes.js';
import { dropPicture, keepPicture } from './pictures.js';

const reduceMotion = () => window.matchMedia('(prefers-reduced-motion: reduce)').matches;

// 写真がないとき（または読み込みに失敗したとき）は、公開鍵から決めた色の円と頭文字
// photo が false のとき（知らない人。store.js の mayLoadPicture）は、写真を読み込まず円と頭文字
export function avatar(profile, { size = 'row', transition = false, photo = true } = {}) {
  const name = displayName(profile);
  const vt = transition && !reduceMotion() ? avatarTransitionName(profile.pubkey) : undefined;
  const fallback = () => {
    const node = el('span', {
      class: `avatar avatar--${size} avatar--fallback`,
      vars: { '--h': hueFromPubkey(profile.pubkey) },
      'aria-hidden': 'true',
      text: initialOf(name),
    });
    if (vt) node.style.viewTransitionName = vt;
    return node;
  };
  const picture = photo ? httpsUrl(profile.picture) : null;
  if (!picture) return fallback();
  const img = el('img', {
    class: `avatar avatar--${size}`,
    src: picture,
    alt: '',
    loading: 'lazy',
    decoding: 'async',
  });
  img.referrerPolicy = 'no-referrer';
  // 表示できた写真（自分と連絡先の人だけ）は端末に残し、次はすぐ出す
  img.addEventListener('load', () => void keepPicture(picture), { once: true });
  img.addEventListener(
    'error',
    () => {
      void dropPicture(picture);
      img.replaceWith(fallback());
    },
    { once: true },
  );
  if (vt) img.style.viewTransitionName = vt;
  return img;
}

export function nav({ start = null, title = '', end = null } = {}) {
  return el(
    'header',
    { class: 'nav' },
    start ?? el('span', { class: 'nav__slot' }),
    title ? el('h1', { class: 'nav__title', text: title }) : el('span', { class: 'nav__slot' }),
    end ?? el('span', { class: 'nav__slot' }),
  );
}

const NOTICE_KEY = 'contacts.home-notice-dismissed';

// ブラウザのタブで開いている人だけに、ホーム画面への追加を一度だけ案内する（platform.safari）
export function homeScreenNotice() {
  if (isDesktop()) return null; // Safari の共有メニューの案内なので、パソコンでは出さない
  if (window.navigator.standalone === true || !window.matchMedia('(display-mode: browser)').matches) return null;
  try {
    if (localStorage.getItem(NOTICE_KEY)) return null;
  } catch {
    // 保存できない環境では、案内を出すだけにする
  }
  const notice = el(
    'aside',
    { class: 'notice', role: 'note' },
    el('p', { text: 'Safariの共有メニューから「ホーム画面に追加」すると、データが消えにくくなります。' }),
    el('button', {
      class: 'button button--text',
      type: 'button',
      onclick: () => {
        try {
          localStorage.setItem(NOTICE_KEY, '1');
        } catch {
          // 次に開いたときも案内が出るだけ
        }
        notice.remove();
      },
    }, '閉じる'),
  );
  return notice;
}

// key があれば、マウスを重ねたときの名前（title）に添える。href のあるものは戻るボタン。押すと履歴を戻る（左端のスワイプと同じ履歴）。href は、親の画面の場所として残す
export function glassCircle({ icon: name, label, href, onMedia = false, onClick, key }) {
  const attrs = {
    class: `glass glass--circle${onMedia ? ' glass--on-media' : ''}`,
    'aria-label': label,
    title: key ? `${label}（${key}）` : label,
  };
  if (href) {
    return el(
      'a',
      {
        ...attrs,
        href,
        onclick: (event) => {
          event.preventDefault();
          goBack(href);
        },
      },
      icon(name),
    );
  }
  return el('button', { ...attrs, type: 'button', onclick: onClick }, icon(name));
}

export function glassCapsule({ text, onMedia = false, onClick }) {
  return el(
    'button',
    { class: `glass glass--capsule${onMedia ? ' glass--on-media' : ''}`, type: 'button', onclick: onClick },
    text,
  );
}

// 読み込みの状態を、一覧の上に一行で出す（読んでいるとき、読めなかったとき）。それ以外は何も出さない
export function syncNote(sync) {
  if (sync.status === 'loading') return el('p', { class: 'sync-note', role: 'status', text: 'リレーから読んでいます…' });
  if (sync.status === 'error') {
    return el('p', { class: 'sync-note', role: 'status', text: 'リレーから読めませんでした。少し待ってから、開き直してください。' });
  }
  return null;
}

// シート（下から出る）。<dialog> を showModal() で開く（platform.safari）。開く処理は main.js が行う
export function sheet({ labelledBy, oncancel }, ...children) {
  // ファイル選びをやめたときの cancel も、ここまで上がってくる。シートを閉じるのは、シート自身の cancel だけ
  const onOwnCancel = (event) => {
    if (event.target === event.currentTarget) oncancel?.(event);
  };
  return el(
    'dialog',
    { class: 'sheet', 'data-sheet': true, 'aria-labelledby': labelledBy, oncancel: onOwnCancel },
    ...children,
  );
}
