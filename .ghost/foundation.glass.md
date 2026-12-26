---
for: ガラス素材（backdrop-filter）を使う場所と使い方。ナビゲーションボタン、検索バー、アクションボタン。
materials:
  - .ghost/materials/tokens.css
---

## Usage

ガラスは、内容の上に浮いて操作するものだけに使う。下にあるものを透かすことで、
「これは内容ではなく、内容を操作する道具」だと伝える。浮いていないものに
ガラスを使うと、その区別が崩れる。

ガラスを使う場所は4つだけ：

1. 上部のナビゲーションボタン（戻る、編集、リストを追加）
2. 下部の検索バーと「＋」ボタン
3. 連絡先カードのアクションボタン（ぼかし背景の上なので `--glass-fill-on-media`。Zap は除く。pattern.contact-card）
4. シートとポップオーバー

## Rules

- ガラスの指定は `background: var(--glass-fill)`、
  `-webkit-backdrop-filter: var(--glass-filter)`、`backdrop-filter: var(--glass-filter)`、
  `box-shadow: var(--glass-edge), var(--glass-shadow)` の組み合わせ。
  iOSのSafariのために `-webkit-` 付きの指定を必ず併記する。
- ガラスの要素は、角丸が `--radius-control`（円またはカプセル）。
- `prefers-reduced-transparency` と `prefers-contrast: more` が有効なときは、
  トークンの側で不透明な `--glass-fallback` に切り替わる。コンポーネントの側で上書きしない。
- ガラスの上の文字とアイコンは `--label`（文字ボタンの場合は `--tint`）。

## Never

- リストの行、項目カード、画面の背景をガラスにしない。代わりに、不透明な `--surface` を使う。
- ガラスの上にガラスを重ねない。代わりに、上に乗る側を不透明にするか、1枚にまとめる。
- スクロールする長いリストの各行に `backdrop-filter` をかけない（描画が重くなる）。代わりに、固定されたクロームだけに使う。
