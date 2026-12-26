---
for: 連絡先カード（1人の詳細画面）とマイカード。ぼかした背景、大きなアバター、アクションボタン、項目カード。
materials:
  - .ghost/materials/tokens.css
  - locator: .ghost/materials/example.screens.html
    note: 3画面の見本。残すのは構造、トークンの使い方、ガラスを使う場所。名前と件数はダミー。
---

## Usage

1人の人に会いに行く画面。その人のアバターをぼかして背景いっぱいに広げ、
画面全体がその人の色になる。この画面だけは、地の色がトークンではなく
その人から決まる。そのため、文字はライト・ダークに関係なく、
常に `*-on-media` のトークン（白い文字）を使う。

アクションボタンは、その人に対してできることを最大4つ並べる。
メッセージ、Zap、共有、ノートの順。メッセージは、メッセージのアプリ（www.nmessage.xyz。contact.atwig.xyz では message.atwig.xyz）のその人との会話を https で開く（issue #20）。連絡先の中では送らない（オーナーの決定、2026-12-21）。
Zap はアプリの中で送る（送る画面を開く。外のウォレットには渡さない）。ノートは Post（www.npost.xyz）で、その人へのメンションを入れた新規ポストを https で開く（閉じればその人のページ）。

## Rules

- 背景：アバター画像を `filter: var(--media-blur)` で大きくぼかし、拡大して画面を覆う。
  その上に `--media-scrim` を重ねる。アバターがなければ `--media-fallback`。
- 上部：左に戻る（ガラスの円、`--glass-fill-on-media`）。右は、自分のカードなら「編集」、
  他人のカードなら「…」メニュー（リストに追加、連絡先から削除）。
- 中央：アバター（`--avatar-card`、円、`view-transition-name` は一覧の行と同じ）、名前（`--text-display`）、
  確認済みアドレス（あれば。`foundation.identity` に従う）。
- 確認済みアドレスの印は、カードの上（on-media）では文字と同じ色にする。
- アクションボタン：`--action-button` の円形のガラス。例外は Zap：₿ のアイコンがはじめから丸で囲まれているので、ガラスの円に入れず、アイコンの丸を `--action-button` の大きさで出す（オーナーの依頼、2026-12-26。線の太さは隣のアイコンと同じ）。文字のラベルは出さず（マイカードも連絡先カードも。オーナーの答え、2026-12-20）、各ボタンに `aria-label` を付ける（連絡先カードは Zap・共有、マイカードは 共有・QRコード。foundation.controls の決まり）。
  メッセージとノートは、いったん出さない（オーナーの決定、2026-12-21。ほかのアプリとのつながりはネイティブのアプリでないとうまくいかないため）。コードはコメントにして残してあり、戻すときは下の決まりに従う。
  メッセージ（メッセージのその人との会話 `https://www.nmessage.xyz/#/c/<npub>` を開く。公開鍵の形が合わないときは押せない見た目にし、`aria-disabled="true"`）、Zap（lud16があるときだけ押せる。ないときは押せない見た目にし、`aria-disabled="true"`。押すと送る画面を開く。送る決まりは `flow.passkey-signin`）、
  共有（npub の文字列をコピーし、ボタンの下に「コピーしました」を2秒出す。コピーできないときは「コピーできませんでした。」。共有シートは使わない）、ノート（Post でその人へのメンションの新規ポスト `https://www.npost.xyz/#/person/<公開鍵の16進>/compose` を開く。閉じればその人のページ。アイコンは Post のアプリアイコンの画像を円に切り抜いたもの。色は変えない）。並び順と位置は固定する。
  メッセージとノートは、連絡先の上で開かず、別のタブで開く（`target="_blank"`、`rel="noopener"`。連絡先は残す）。
- Zap の送る画面：金額は数字で入れる（既定の金額はない）。金額の書き方は BIP 177（ポストと同じ）：sats とは書かず、整数の前に ₿（「₿1,200」。₿1 = 1 sat）。ひとこと（任意、200字まで）。払いは、NWC があれば NWC、なければブラウザの WebLN、どちらもなければ請求書を出す（請求書はコピーして外のウォレットで払う）。送るボタンを押したときに Face ID で確認する（`flow.passkey-signin`）。送っている間は Escape で閉じない。払えたらシートを閉じ、払えないときは請求書を出す（「₿1,200 の請求書です。」）。
- 連絡先に入っていない人：アクションボタンの下に主ボタン「連絡先に追加」を置く。
- 項目カード（`--surface-on-media`、`--radius-surface`）の並び：
  Nostr ID（等幅、省略表示、タップでコピー）→ 確認済みアドレス → ライトニングアドレス → ウェブサイト →
  自己紹介 → 入っているリスト。各カードは、上にラベル（`--text-label`、`--label-secondary-on-media`）、下に値。
  値がない項目のカードは出さない。
- 連絡先に入っている人：最後に「連絡先から削除」（`--destructive` の文字）。確認を経て `flow.contacts-write` に従う。
- マイカード：アクションボタンの代わりに「共有」（追加のリンク `#/add/<npub>` を `navigator.share` で共有シートに渡す。使えないときはリンクをコピーし、結果（「コピーしました」など）をボタンの下に2秒出す）と「QRコード」（Nostr IDのQR）を出し、項目カードの最後に「鍵とセキュリティ ›」を置く。ラベルは出さない（上のアクションボタンの決まり）。

## Never

- 背景のぼかしを、項目カードやボタンに `backdrop-filter` で重ねない。代わりに、項目カードはぼかさず、色を重ねる（`--surface-on-media`）。
- 自己紹介の中のHTMLやMarkdownを描画しない。代わりに、テキストとして出し、URLだけをリンクにする。

## Skeleton

```html
<body class="screen screen--media">
  <div class="media-bg" aria-hidden="true"><img src="{picture}" alt=""></div>

  <header class="nav nav--on-media">
    <a class="glass glass--circle glass--on-media" href="#/contacts" aria-label="戻る"><svg class="icon" aria-hidden="true"><!-- chevron-left --></svg></a>
    <span class="nav__spacer"></span>
    <button class="glass glass--circle glass--on-media" type="button" aria-label="その他" popovertarget="card-menu"><svg class="icon" aria-hidden="true"><!-- more --></svg></button>
  </header>

  <main class="card">
    <img class="avatar avatar--card" src="{picture}" alt="" style="view-transition-name: avatar-{pubkey8}">
    <h1 class="card__name">{name}</h1>
    <p class="card__nip05">{nip05}</p>

    <ul class="actions">
      <!-- メッセージ（いったん出さない）：<li><a class="glass glass--action glass--on-media" href="https://www.nmessage.xyz/#/c/{npub}" target="_blank" rel="noopener" aria-label="メッセージ"><svg class="icon" aria-hidden="true"></svg></a></li> -->
      <li><button class="action__mark" type="button" aria-label="Zap" aria-disabled="{noLud16}"><svg class="icon" aria-hidden="true"></svg></button></li>
      <li><button class="glass glass--action glass--on-media" type="button" aria-label="共有"><svg class="icon" aria-hidden="true"></svg></button></li>
      <!-- ノート（いったん出さない）：<li><a class="glass glass--action glass--on-media" href="https://www.npost.xyz/#/person/{pubkeyHex}/compose" target="_blank" rel="noopener" aria-label="ノート"><img class="action__image" src="./icons/post-icon.png" alt="" width="60" height="60"></a></li> -->
    </ul>

    <section class="fields">
      <button class="field" type="button">
        <span class="field__label">Nostr ID</span>
        <span class="field__value field__value--mono">{npubShort}</span>
      </button>
      <div class="field">
        <span class="field__label">確認済みアドレス</span>
        <span class="field__value">{nip05}</span>
      </div>
    </section>
  </main>
</body>
```
