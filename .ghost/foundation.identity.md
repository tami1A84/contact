---
for: 人を表示するとき。アバター、名前、確認済みアドレス、Nostr IDの出し方と優先順位。
materials:
  - .ghost/materials/tokens.css
---

## Usage

このアプリの主役は人。人を表すときは、人が見分けやすい順に出す：
写真 → 名前 → 確認済みアドレス → Nostr ID。16進数の公開鍵は、
「鍵とセキュリティ」の画面以外では出さない。

プロフィール（kind:0）は他人が書いたデータなので、信頼できない入力として扱う。
長すぎる名前、制御文字、HTML、壊れた画像URLが来ることを前提にする。

## Rules

- 名前の優先順位：`display_name` → `name` → 確認済みアドレスの@より前 → 省略したNostr ID。
- 名前は1行で収め、末尾を省略する（`text-overflow: ellipsis`）。改行や制御文字は取り除く。
- アバターは常に円。画像は `object-fit: cover`、`loading="lazy"`、`decoding="async"`。
- 写真がない、または読み込みに失敗したときは、フラットな円に名前の1文字目
  （書記素単位、`Intl.Segmenter` で取り出す）を白で載せる。円の色は
  `hsl(<pubkeyから決めた色相> var(--avatar-fallback-s) var(--avatar-fallback-l))`。
  色相は、pubkeyの先頭2バイトを360で割った余り。
- 確認済みアドレス（NIP-05）は、検証できたときだけ `--verified` のチェックを付ける。
  検証前や失敗したときは、チェックを付けず、アドレスもグレーで出す。
  `_@domain` はドメインだけを表示する。
- 自分自身の行には、右端に `--label-secondary` で「自分」と出す。
- プロフィールの `about` やURLはテキストとして描画する。`innerHTML` に入れない（Obligation）。

## Never

- 一覧の行に、Nostr IDや公開鍵を名前の代わりに大きく出さない。代わりに、名前がないときも省略したIDを `--label-secondary` で控えめに出す。
- 写真がないときに、人のシルエットのアイコンやグラデーションを出さない。代わりに、pubkeyから決めた色の円と頭文字を出す。
