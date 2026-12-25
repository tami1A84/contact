---
name: no-signing-on-read
description: 見るだけの操作ではパスキーの確認を求めず、鍵の削除をサインアウトに使っていない。
severity: high
references:
  - flow.passkey-signin
---

`signEvent`、`nip44Encrypt`、`nip44Decrypt`、`exportNostrKey` を呼ぶ経路が、書き込み、非公開リストの読み書き、
「鍵とセキュリティ」のどれかにだけあるかを確認する（非公開リストの復号は、そのリストを開いたときだけ許可する）。
例外は、共通のブロックの一覧が変わったあとの1回だけ（`app/blocked.js`）。一覧が変わっていないのに求めていれば指摘する。
サインアウトに `clearStoredKeyInfo()` や `setStorageOptions({ enabled: false })` を使っていれば指摘する。
普段の画面に「秘密鍵」「署名」「イベント」という文言があれば指摘する。
