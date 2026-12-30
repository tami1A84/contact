---
for: HTMLのhead、Webアプリマニフェスト、ビューポート、スクロール、ストレージ、オフライン、共有、通知など、iPhoneのSafariで動かすための実装。
---

## Usage

前提とする環境は、**iOS 18以降のSafariで、ホーム画面に追加したWebアプリ**。
Safariのタブで開いた場合も動くようにするが、体験の基準はホーム画面から
起動した状態に置く。iOS 18以降としたのは、NosskeyがWebAuthnのPRF拡張を必要とするため。

ネイティブらしさは、真似た見た目からではなく、OSの仕組みにそのまま乗ることで
生まれる。文書そのものをスクロールさせる、システムフォントを使う、ネイティブの
スイッチを使う、OSの共有シートを呼ぶ、といったことを優先する。

## Rules

- ビューポートは `width=device-width, initial-scale=1, viewport-fit=cover`。
  ピンチによる拡大を禁止しない（`user-scalable=no` と `maximum-scale` は使わない。Obligation）。
- `theme-color` はライトとダークで2つ書く（`media="(prefers-color-scheme: dark)"`）。
- `manifest.webmanifest`：`"display": "standalone"`、`"lang": "ja"`、`"name": "連絡先"`、
  `id` と `start_url` を指定し、アイコンは192px・512px・maskableを用意する。あわせて180pxの
  `apple-touch-icon` と `<meta name="apple-mobile-web-app-title" content="連絡先">` を置く。
- ホーム画面とタブのアイコンは、白い地を残さず、粘土の色を端まで（オーナーの依頼、2026-12-23）。角丸は付けない（OSが付ける）。
- 高さは `100dvh` と `env(safe-area-inset-*)` で決める。`100vh` は使わない。
- スクロールするのは文書そのもの（`body`）にする。内側の要素に `overflow: auto` で
  画面全体のスクロールを作らない。こうすると、ステータスバーをタップして先頭へ戻る動きと、
  ゴムのように伸びる慣性スクロールがそのまま使える（例外は、パソコンで並べた左の列だけ。`foundation.desktop`）。
- 押せる要素には `-webkit-tap-highlight-color: transparent` と `touch-action: manipulation`。
- 連絡先とプロフィールはIndexedDBにキャッシュし、起動したらまずキャッシュを表示してから
  リレーと同期する。初回の同期のあとで `navigator.storage.persist()` を呼ぶ。
  連絡先の人の名前と写真は、リレーと人ごとに「どこまで読んだか」を端末に残し、変わった分だけを頼む（6時間分は重ねる）。1日に一度と、初めて読む人・リレー、端末に名前がない人は、まるごと読む。
  リレーが最後まで返事をしたときだけ、先へ進める（オーナーの依頼、2026-12-30。`app/profile-places.js`）。
- Safariのタブで開いている場合（`navigator.standalone !== true` かつ
  `display-mode: browser`）は、一覧の最下部に一度だけ「ホーム画面に追加すると、
  データが消えにくくなります」と案内する（閉じたら二度と出さない）。理由：ホーム画面に
  追加していないサイトでは、Safariはしばらく使われなかったスクリプトのデータを削除する。
- Service Workerで画面の骨組み（HTML、CSS、JS、アイコン）をキャッシュし、オフラインでも起動できるようにする。
- リレーとのWebSocketは、`visibilitychange` と `pageshow` で再接続する
  （バックグラウンドに回ると、iOSが接続を切るため）。
- 共有は `navigator.share()`、Nostr IDのコピーは `navigator.clipboard.writeText()`。
  コピーしたら、その場所に「コピーしました」と短く出す（トーストは使わない）。
- シートは `<dialog>` と `showModal()`、メニューは `popover` 属性で作る。
- Web Pushと `navigator.setAppBadge()` は、ホーム画面のWebアプリだけで使える。
  通知の許可は、ユーザーが通知に関わる操作をしたときに求める。起動時には求めない。

### 検索のマイク（オーナーの依頼、2026-12-29）

- 検索欄の右端にマイクを置く。iPhone だけ。パソコンと、聞き取り（`SpeechRecognition`）のない iPhone には出さない。検索のほかの入力欄には置かず、iOSのキーボードのマイクに任せる。
- 押すと iPhone の聞き取りで、話した言葉を欄に入れ、打ったときと同じに絞り込む。2秒とだえたら終わる。もう一度押しても終わる。入れるだけで、確定や送信はしない。
- 聞いているあいだは、マイクの円を `--tint` で塗り、欄の薄い字を「聞いています」にする。何も聞こえなければ「聞き取れません」、許可がなければ「使えません」と出し、前の言葉に戻す。
- iOS 27 には、2回目から黙る不具合がある（WebKit 326069・321436・331739）。黙ったあとは、マイクを押すと欄を開き、キーボードのマイクで話せるようにする。アプリを開き直すと、また聞き取りから試す。
- 声は、iPhone の中で聞き取れないとき、Apple に送られることがある。@twig には届かない。
- 部品は `app/dictate.js`。検索のある5つのアプリ（連絡先・メッセージ・ポスト・カレンダー・リレー）で同じ中身にする。

## Never

- `alert()`、`confirm()`、`prompt()` を使わない。代わりに、`<dialog>` で作ったアクションシートを使う。
- Chrome向けの手当て（独自のPWAインストールボタン、`beforeinstallprompt`）を前提にしない。代わりに、iOSの共有メニューから「ホーム画面に追加」する手順を案内する。
