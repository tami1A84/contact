---
name: glass-only-on-floating-chrome
description: backdrop-filterは、浮いて操作する要素にだけ使われている。
severity: high
references:
  - foundation.glass
---

変更されたCSSとマークアップの中で `backdrop-filter` か `--glass-filter` を使っている箇所を、すべて確認する。
対象が、ナビゲーションボタン、下部の検索欄と「＋」、連絡先カードのアクションボタン、シート、
ポップオーバーのどれでもない場合は指摘する。リストの行、項目カード、画面の背景に使っている場合と、
ガラスの中にガラスを重ねている場合も指摘する。`-webkit-backdrop-filter` を併記していない場合も指摘する。
