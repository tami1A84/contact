---
for: リスト画面（連絡先の親の階層）。すべての連絡先、公開リスト、自分だけのリスト、リストの追加・編集。
materials:
  - .ghost/materials/tokens.css
  - locator: .ghost/materials/example.screens.html
    note: 3画面の見本。残すのは構造、トークンの使い方、ガラスを使う場所。名前と件数はダミー。
---

## Usage

連絡先を、目的ごとのまとまりで見る画面。iCloudのアカウントごとのグループに
あたるものとして、Nostrでは「公開リスト」と「自分だけ」（暗号化した非公開リスト）の
2つのセクションを置く。どちらもNIP-51のフォローセット（kind:30000）。

## Rules

- 地は `--bg-grouped`。各行は `--radius-surface` の独立した面にする。
- 上部：左に「編集」（ガラスのカプセル）、中央に「リスト」、右に「リストを追加」（ガラスのカプセル）。
- 先頭の行：2人のアイコン、「すべての連絡先」、件数（`--label-secondary`）、「›」。
- セクションの見出し「公開リスト」「自分だけ」は `--text-section` と `--label-secondary`。
  右端に開閉の「⌄」を置き、開閉の状態は端末に保存する。
- 各リストの行：リスト名、件数、「›」。行を押すと、そのリストに絞った一覧
  （`pattern.contact-list` と同じ構成で、タイトルがリスト名になる）に進む。
- 「リストを追加」は、名前の入力と「自分だけ」のスイッチを持つシートを開く。
- 編集モードでは、各行の左に削除、右に並べ替えのつまみを出す。削除は確認のアクションシートを経由する。
- 書き込みは `flow.contacts-write` に従う。

## Never

- 件数を大きな数字やバッジで目立たせない。代わりに、行の右端に `--label-secondary` で出す。
- 公開と非公開を色やアイコンだけで区別しない。代わりに、セクションを分け、見出しに文字で書く。

## Skeleton

```html
<body class="screen screen--grouped">
  <header class="nav">
    <button class="glass glass--capsule" type="button">編集</button>
    <h1 class="nav__title">リスト</h1>
    <button class="glass glass--capsule" type="button">リストを追加</button>
  </header>

  <main class="grouped">
    <a class="cell" href="#/contacts">
      <svg class="icon" aria-hidden="true"><!-- users --></svg>
      <span class="cell__title">すべての連絡先</span>
      <span class="cell__value">{contactCount}</span>
      <svg class="icon icon--chevron" aria-hidden="true"><!-- chevron-right --></svg>
    </a>

    <details class="group" open>
      <summary class="group__header">公開リスト</summary>
      <a class="cell" href="#/lists/{d}">
        <span class="cell__title">{listName}</span>
        <span class="cell__value">{listCount}</span>
        <svg class="icon icon--chevron" aria-hidden="true"><!-- chevron-right --></svg>
      </a>
    </details>

    <details class="group" open>
      <summary class="group__header">自分だけ</summary>
      <!-- 非公開リストの .cell -->
    </details>
  </main>
</body>
```
