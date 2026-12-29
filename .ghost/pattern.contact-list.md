---
for: 連絡先の一覧画面（起動したときの画面）。マイカード、五十音・アルファベット順の行、検索、追加。
materials:
  - .ghost/materials/tokens.css
  - locator: .ghost/materials/example.screens.html
    note: 3画面の見本。残すのは構造、トークンの使い方、ガラスを使う場所。名前と件数はダミー。
---

## Usage

起動して最初に見る画面。主役は名前の列。上から順に、マイカード、連絡先の行が
並び、下に検索と「＋」が浮いている。ユーザーはここで「あの人どこだっけ」を
数秒で解決する。

検索欄は、絞り込みと新しい人探しの2つを兼ねる。名前、確認済みアドレス、
Nostr IDで手元の連絡先を絞り込み、npub・nprofile・NIP-05の形をした文字が
入力されたら、手元にない人もリレーから探して別のセクションに出す。

## Rules

- 上部：左に戻るボタン（ガラスの円、`aria-label="リスト"`、リスト画面へ）、中央にタイトル「連絡先」。
- マイカードの行：大きめのアバター、名前（`--text-title`）、その下に「マイカード」
  （`--label-secondary`）。行の下には全幅のセパレーター。
- 連絡先の行：アバター（`--avatar-row`）、名前（`--text-body`）。セパレーターは名前の左端から始める。
  自分自身の行には、右端に「自分」と出す。
- ブロックした人（@twig のアプリで共通の一覧。`foundation.family` の「ブロック」）は、一覧・リスト・検索・件数に出さない。連絡先とリストの中身は変えない。カードのリンクを開いたときは、そのまま見せる。
- 並び順は `Intl.Collator('ja', { sensitivity: 'base', numeric: true })`。
- 連絡先が20人を超えたら、見出しを出す。見出しは、英字はA〜Z、かなは行（あ・か・さ・た・な・は・ま・や・ら・わ）、
  それ以外は「#」。見出しは `position: sticky` で上部のナビゲーションの下に貼り付ける。
  右端に、見出しへ飛ぶ縦の索引を置く。
- 下部：ガラスのカプセルの検索欄（虫めがね、プレースホルダー「検索」、iPhone では右端にマイク）と、ガラスの円の「＋」
  （`aria-label="連絡先に追加"`、追加のシートを開く）。
- 検索中は、一致する連絡先を上に、「Nostrで見つかった人」を下のセクションに分けて出す。
- 連絡先が0人のとき：「Nostrでつながっている人をここに集めましょう」と、主ボタン「連絡先に追加」。

## Never

- 行に自己紹介、最新の投稿、フォロワー数を出さない。代わりに、行には名前だけを出し、詳しいことは連絡先カードで見せる。
- 検索欄を上部に置かない。代わりに、親指の届く下部に固定する。

## Skeleton

```html
<body class="screen screen--plain">
  <header class="nav">
    <a class="glass glass--circle" href="#/lists" aria-label="リスト"><svg class="icon" aria-hidden="true"><!-- chevron-left --></svg></a>
    <h1 class="nav__title">連絡先</h1>
    <span class="nav__spacer"></span>
  </header>

  <main class="list list--plain">
    <a class="row row--mycard" href="#/me">
      <img class="avatar avatar--mycard" src="{myPicture}" alt="" style="view-transition-name: avatar-{myPubkey8}">
      <span class="row__text">
        <span class="row__title">{myName}</span>
        <span class="row__subtitle">マイカード</span>
      </span>
    </a>

    <section class="list__section" aria-labelledby="sec-{key}">
      <h2 class="list__header" id="sec-{key}">{sectionKey}</h2>
      <a class="row" href="#/p/{npub}">
        <img class="avatar" src="{picture}" alt="" loading="lazy" decoding="async" style="view-transition-name: avatar-{pubkey8}">
        <span class="row__title">{name}</span>
        <span class="row__trailing">{selfLabel}</span>
      </a>
    </section>

    <nav class="index" aria-label="索引"><!-- A–Z, あ–わ, # --></nav>
  </main>

  <footer class="dock">
    <label class="glass glass--capsule search">
      <svg class="icon" aria-hidden="true"><!-- search --></svg>
      <input type="search" placeholder="検索" enterkeyhint="search" autocapitalize="off" autocorrect="off" aria-label="連絡先を検索">
    </label>
    <button class="glass glass--circle" type="button" aria-label="連絡先に追加"><svg class="icon" aria-hidden="true"><!-- plus --></svg></button>
  </footer>
</body>
```
