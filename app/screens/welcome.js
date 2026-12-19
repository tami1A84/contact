// 初回の画面：アプリ名、1文の説明、パスキーの2つのボタンだけ（flow.passkey-signin）
import { el } from '../dom.js';

export function welcomeScreen() {
  return {
    bodyClass: 'screen screen--plain',
    nodes: [
      el(
        'main',
        { class: 'welcome' },
        el('h1', { class: 'welcome__title', text: '連絡先' }),
        el('p', { class: 'welcome__lead', text: 'Nostrでつながっている人を、住所録のように静かに見られるアプリです。' }),
        el(
          'div',
          { class: 'welcome__actions' },
          el('button', { class: 'button button--primary', type: 'button', text: 'パスキーで始める' }),
          el('button', { class: 'button button--text', type: 'button', text: 'パスキーでログイン' }),
        ),
      ),
    ],
  };
}
