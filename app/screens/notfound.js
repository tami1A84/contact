// 見つからない連絡先・リストの画面
import { el } from '../dom.js';
import { glassCircle, nav } from '../components.js';

export function notFoundScreen() {
  return {
    bodyClass: 'screen screen--plain',
    nodes: [
      nav({
        start: glassCircle({ icon: 'back', label: 'リスト', href: '#/lists' }),
        title: '連絡先',
      }),
      el(
        'main',
        { class: 'page-plain column' },
        el(
          'section',
          { class: 'empty' },
          el('p', { class: 'empty__text', text: 'この連絡先は見つかりません。一覧から選び直してください。' }),
        ),
      ),
    ],
  };
}
