# AGENTS.md

「連絡先」は、iPhoneのSafari（ホーム画面Webアプリ）向けのNostr連絡先クライアントです。

## デザインとブランド

UI、コピー、鍵や署名の流れを作る前に、必ず ghost のガイドを読んでください。

```sh
npx @design-intelligence/ghost gather "<これからやること>"
npx @design-intelligence/ghost pull <当てはまるID…>
```

- トークンの出どころは `.ghost/materials/tokens.css` だけです。
- 3画面の見本は `.ghost/materials/example.screens.html` にあります。
- 変更したら `npx @design-intelligence/ghost review` でチェックを確認してください。
- ガイドに書かれていない、鍵・署名・公開範囲・フォローリストの書き込みに関わる判断は、実装する前に人間に確認してください。
